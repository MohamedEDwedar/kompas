import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t, trStored } from '@/i18n';
import { deltaVsLastPeriod, dotLine } from '@/i18n/compose';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { demoAnalytics } from '@/data/demo/analytics';
import { demoFigures, demoTotals } from '@/data/demo/money';
import { formatCents } from '@/lib/money';
import { getDb } from '@/data/db';
import { listMessages, threadIdFor, type ChatMessageRow } from '@/data/repos/chat';
import { listSalaryDates } from '@/data/repos/engineInputs';
import { getSetting } from '@/data/repos/settings';
import { listCategories } from '@/data/repos/transactions';
import { lookedUp, runChat, type ChatLlm } from '@/integrations/llm/chat';
import { ModelError } from '@/integrations/model';
import { afterAlertInputChange } from './usePlanWrites';
import { invalidate, qk } from './queryKeys';

// kompas-ui-spec.md §4 ChatBubble (24 Sep 2026): an answer leads with a figure card — the amount, a meta
// line and a chart — then the text, where Kompas looked it up, and follow-up pills. A `stack` chart is
// the period's budget spend, which the screen supplies (the same Today model PeriodBar reads).
// Phase 8: a model's answer has no figure card (Screen/Chat-Live) — only answers the app composes carry one —
// and a question still in progress shows "Kompas zoekt het op…" with the tools looked up so far (`pending`).
export interface ChatAnswer {
  figureCents?: number;
  /** The figure shows its cents (the Assistant's frame: € 642,70); the others show whole euros. */
  figureExact?: boolean;
  meta?: string;
  chart?: { kind: 'stack' } | { kind: 'mini'; rows: { label: string; cents: number; colorKey: string }[] };
  text: string;
  source: string;
  followups: { label: string; route?: string }[];
  pending?: boolean;
}

export interface ChatModel {
  // null in the `state=empty` case (prototype/parts/4c-extra-screens.html Screen/Chat-Empty): no
  // exchange has happened yet, only the intro paragraph + suggestions show.
  thread: { me: string; ai: ChatAnswer }[] | null;
  suggestions: string[];
  /** Sends a question; false when it could not be answered (a toast said why), so the screen gives it back. */
  send: (question: string) => Promise<boolean>;
  pending: boolean;
}

/** Today's saved rows as the screen's thread: each answered question with its answer and the tools it used. */
export function threadFromRows(rows: ChatMessageRow[], lang: Lang): { me: string; ai: ChatAnswer }[] {
  const out: { me: string; ai: ChatAnswer }[] = [];
  let q: string | null = null;
  let tools: string[] = [];
  for (const r of rows) {
    if (r.role === 'user') { q = r.content; tools = []; }
    else if (r.role === 'tool_call' && r.toolName) tools.push(r.toolName);
    else if (r.role === 'assistant' && q != null) { out.push({ me: q, ai: { text: r.content, source: lookedUp(tools, lang), followups: [] } }); q = null; }
  }
  return out;
}

/** Dialog/chat-confirm's title and body for one write the model asks for. */
export function confirmCopy(name: string, args: Record<string, unknown>, categoryLabel: string | null, lang: Lang): { title: string; body: string } {
  const promise = t('the-assistant-only-changes-something-if-you-allo', lang);
  const cents = (v: unknown) => formatCents(Number(v) || 0, { lang });
  if (name === 'add_to_wishlist') return { title: t('add-to-your-wishes', lang), body: `${String(args.label ?? '')} · ${cents(args.amount_cents)}. ${promise}` };
  if (name === 'log_cash') {
    const parts = [cents(args.amount_cents), categoryLabel ? trStored(categoryLabel, lang) : String(args.category ?? ''), ...(args.note ? [String(args.note)] : [])];
    return { title: t('log-cash', lang), body: `${dotLine(parts, lang)}. ${promise}` };
  }
  return { title: t('mark-the-inbox-item-as-read', lang), body: promise };
}

/** Opens the confirm dialog and settles once: a button, or the dialog closing any other way (declines). */
function askOwner(name: string, args: Record<string, unknown>, categoryLabel: string | null, lang: Lang): Promise<boolean> {
  return new Promise((resolve) => {
    const o = useOverlay.getState();
    let settled = false;
    let unsub = () => {};
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      unsub();
      if (useOverlay.getState().dialog?.props === props) useOverlay.getState().closeDialog();
      resolve(ok);
    };
    const props: Record<string, unknown> = {
      ...confirmCopy(name, args, categoryLabel, lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary' as const, autofocus: true, onPress: () => done(false) },
        { label: t('allow', lang), variant: 'primary' as const, onPress: () => done(true) },
      ],
    };
    o.openDialog('chat-confirm', props);
    unsub = useOverlay.subscribe((s) => { if (s.dialog?.props !== props) done(false); });
  });
}

// Demo keeps the fixture thread (the fixture is the demo's data); outside demo the thread is today's saved
// conversation and `send` runs the on-device tool loop (Phase 8).
export function useChat(opts: { llm?: ChatLlm } = {}): ChatModel {
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const showToast = useOverlay((s) => s.showToast);
  const client = useQueryClient();
  const busy = useRef(false);
  const [live, setLive] = useState<{ question: string; tools: string[] } | null>(null);
  const day = threadIdFor(new Date());
  const rows = useQuery({ queryKey: [qk.chat, day], queryFn: () => listMessages(getDb(), day), enabled: !demo });

  async function send(question: string): Promise<boolean> {
    // Screen/Chat-Live's send button opens Dialog/chat-confirm for the headphones in its thread
    // (`openDialog('dlg-chat-confirm')`); both buttons just close it, as in the prototype.
    if (demo && state === 'live') { openDemoConfirm(lang); return true; }
    if (demo) { showToast(t('question-sent', lang)); return true; }
    // One tool loop per thread: a second question while one runs stays in the composer (false), instead of interleaving rows.
    if (busy.current) { showToast(t('one-question-at-a-time', lang)); return false; }
    busy.current = true;
    setLive({ question, tools: [] });
    const db = getDb();
    let wrote = false;
    try {
      const [payday, salaryDates, categories] = await Promise.all([getSetting<number>(db, 'payday'), listSalaryDates(db), listCategories(db)]);
      await runChat(db, question, {
        ctx: { db, now: new Date(), payday, lang, salaryDates },
        llm: opts.llm,
        onEvent: (e) => {
          if (e.type === 'tool_call') setLive((l) => l && { ...l, tools: [...l.tools, e.name] });
          else if (e.type === 'confirm') {
            const a = (e.args ?? {}) as Record<string, unknown>;
            void askOwner(e.name, a, categories.find((c) => c.key === a.category)?.label ?? null, lang).then(e.resolve);
          } else if (e.type === 'wrote') wrote = true;
          else if (e.type === 'error') showToast(e.message);
        },
      });
      return true;
    } catch (e) {
      showToast(t(e instanceof ModelError && e.code === 'not-configured' ? 'set-up-a-provider-and-api-key-first' : 'provider-not-reachable', lang));
      return false;
    } finally {
      if (wrote) {
        await afterAlertInputChange(db).catch(() => undefined);
        await invalidate(client, 'chatWrite');
      } else await invalidate(client, 'chatMessage');
      busy.current = false;
      setLive(null);
    }
  }

  if (demo && state === 'live') return { ...demoLiveChat(lang), send, pending: true };
  if (demo || state === 'empty') return { ...demoChat(lang, state === 'empty' || !demo), send, pending: false };
  const thread = threadFromRows(rows.data ?? [], lang);
  if (live) thread.push({ me: live.question, ai: { text: t('kompas-is-looking-it-up', lang), source: lookedUp(live.tools, lang), followups: [], pending: true } });
  return { thread: thread.length ? thread : null, suggestions: suggestionsFor(lang, !thread.length), send, pending: live != null };
}

function suggestionsFor(lang: Lang, empty: boolean): string[] {
  return empty
    ? [
        t('where-did-my-money-go-this-period', lang),
        t('what-happens-if-i-cancel-the-gym', lang),
        t('how-much-did-i-spend-on-snacks', lang),
        t('what-did-i-spend-most-on-in-groceries-and-how-do', lang),
      ]
    : [
        t('where-did-my-money-go-this-period', lang),
        t('what-happens-if-i-cancel-the-gym', lang),
        t('what-did-i-spend-most-on-in-groceries', lang),
      ];
}

function demoChat(lang: Lang, empty: boolean): Pick<ChatModel, 'thread' | 'suggestions'> {
  return {
    thread: empty
      ? null
      : [
          {
            me: t('where-did-my-money-go-this-period', lang),
            ai: {
              figureCents: demoFigures.outVariableCents,
              figureExact: true,
              meta: `${t('variable-this-period', lang)} · ${deltaVsLastPeriod(formatCents(demoFigures.outVariableCents - demoTotals.before.outVariableCents, { lang, sign: 'plus', whole: true }), lang)}`,
              chart: { kind: 'stack' },
              text: t('your-variable-spending-was-eur-642-70-eur-60-mor', lang),
              source: t('looked-up-period-overview', lang),
              followups: [{ label: t('movers-up-and-down', lang), route: '/money/changed' }, { label: t('compare-with-last-period', lang) }],
            },
          },
          {
            me: t('how-much-did-i-spend-on-snacks', lang),
            ai: {
              figureCents: demoAnalytics.snacks.cents,
              meta: t('snacks-drink-3-receipts-23-of-your-groceries', lang),
              chart: { kind: 'mini', rows: demoAnalytics.snacks.stores.map((r) => ({ ...r, colorKey: CATEGORY_KEY.groceries })) },
              text: t('eur-71-on-snacks-and-drink-across-3-receipts-thi', lang),
              source: t('looked-up-receipts-this-period', lang),
              followups: [{ label: t('per-receipt', lang) }, { label: t('view-groceries', lang), route: '/shopping/products' }],
            },
          },
        ],
    // prototype/parts/1-head.html Screen/Chat has 3 suggestions (the running thread already answered
    // the 4th, "Hoeveel gaf ik uit aan snacks?"); Screen/Chat-Empty has all 4 (nothing asked yet).
    suggestions: suggestionsFor(lang, empty),
  };
}

// prototype/parts/4c-extra-screens.html Screen/Chat-Live (`/assistant?state=live&demo=1`): a model's answer (no
// figure card) and a question still in progress, its AI bubble showing "Kompas zoekt het op…" with the
// tool looked up so far. Nothing has answered the running thread's suggestions, so the 3 of Screen/Chat.
function demoLiveChat(lang: Lang): Pick<ChatModel, 'thread' | 'suggestions'> {
  return {
    thread: [
      {
        me: t('how-much-did-i-spend-on-snacks-last-period', lang),
        ai: { text: t('last-period-you-spent-eur-41-20-on-snacks-on-you', lang), source: t('looked-up-receipts-this-period', lang), followups: [] },
      },
      {
        me: t('put-headphones-of-eur-249-on-my-wishes', lang),
        ai: { text: t('kompas-is-looking-it-up', lang), source: t('looked-up-wishes', lang), followups: [], pending: true },
      },
    ],
    suggestions: suggestionsFor(lang, false),
  };
}

function openDemoConfirm(lang: Lang) {
  const { openDialog, closeDialog } = useOverlay.getState();
  openDialog('chat-confirm', {
    title: t('add-to-your-wishes', lang),
    body: t('headphones-eur-249-00-the-assistant-only-changes', lang),
    actions: [
      { label: t('cancel', lang), variant: 'secondary' as const, autofocus: true, onPress: closeDialog },
      { label: t('allow', lang), variant: 'primary' as const, onPress: closeDialog },
    ],
  });
}
