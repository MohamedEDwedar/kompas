import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t, tr } from '@/i18n';
import { deltaVsLastPeriod } from '@/i18n/compose';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { demoAnalytics } from '@/data/demo/analytics';
import { formatCents } from '@/lib/money';
import { getDb } from '@/data/db';
import { listMessages, threadIdFor, type ChatMessageRow } from '@/data/repos/chat';
import { listSalaryDates } from '@/data/repos/engineInputs';
import { getSetting } from '@/data/repos/settings';
import { listCategories } from '@/data/repos/transactions';
import { lookedUp, runChat, type ChatLlm } from '@/integrations/llm/chat';
import { LlmError } from '@/integrations/llm/openaiCompatible';
import { afterAlertInputChange } from './usePlanWrites';

// kompas-ui-spec.md §4 ChatBubble (24 Sep 2026): an answer leads with a figure card — the amount, a meta
// line and a chart — then the text, where Kompas looked it up, and follow-up pills. A `stack` chart is
// the period's budget spend, which the screen supplies (the same Today model PeriodBar reads).
// Phase 8: a model's answer has no figure card (Screen/Chat-Live) — only answers the app composes carry one —
// and a question still in progress shows "Kompas zoekt het op…" with the tools looked up so far (`pending`).
export interface ChatAnswer {
  figureCents?: number;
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
  const promise = t('chat-verandert-alleen-iets-als-jij-het-toestaat', lang);
  const cents = (v: unknown) => formatCents(Number(v) || 0);
  if (name === 'add_to_wishlist') return { title: t('op-je-wensenlijst-zetten', lang), body: `${String(args.label ?? '')} · ${cents(args.amount_cents)}. ${promise}` };
  if (name === 'log_cash') {
    const parts = [cents(args.amount_cents), categoryLabel ? tr(categoryLabel, lang) : String(args.category ?? ''), ...(args.note ? [String(args.note)] : [])];
    return { title: t('contant-noteren', lang), body: `${parts.join(' · ')}. ${promise}` };
  }
  return { title: t('melding-als-gelezen-markeren', lang), body: promise };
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
        { label: t('annuleren', lang), variant: 'secondary' as const, autofocus: true, onPress: () => done(false) },
        { label: t('toestaan', lang), variant: 'primary' as const, onPress: () => done(true) },
      ],
    };
    o.openDialog('chat-confirm', props);
    unsub = useOverlay.subscribe((s) => { if (s.dialog?.props !== props) done(false); });
  });
}

// Demo keeps the fixture thread (same convention as useReview); outside demo the thread is today's saved
// conversation and `send` runs the on-device tool loop (Phase 8).
export function useChat(opts: { llm?: ChatLlm } = {}): ChatModel {
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const showToast = useOverlay((s) => s.showToast);
  const client = useQueryClient();
  const [live, setLive] = useState<{ question: string; tools: string[] } | null>(null);
  const day = threadIdFor(new Date());
  const rows = useQuery({ queryKey: ['chat', day], queryFn: () => listMessages(getDb(), day), enabled: !demo });

  async function send(question: string): Promise<boolean> {
    // Screen/Chat-Live's send button opens Dialog/chat-confirm for the headphones in its thread
    // (`openDialog('dlg-chat-confirm')`); both buttons just close it, as in the prototype.
    if (demo && state === 'live') { openDemoConfirm(lang); return true; }
    if (demo) { showToast(t('vraag-verstuurd', lang)); return true; }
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
      showToast(t(e instanceof LlmError && e.code === 'not-configured' ? 'stel-eerst-een-aanbieder-en-api-sleutel-in' : 'aanbieder-niet-bereikbaar', lang));
      return false;
    } finally {
      if (wrote) {
        await afterAlertInputChange(db).catch(() => undefined);
        await client.invalidateQueries();
      } else await client.invalidateQueries({ queryKey: ['chat'] });
      setLive(null);
    }
  }

  if (demo && state === 'live') return { ...demoLiveChat(lang), send, pending: true };
  if (demo || state === 'empty') return { ...demoChat(lang, state === 'empty' || !demo), send, pending: false };
  const thread = threadFromRows(rows.data ?? [], lang);
  if (live) thread.push({ me: live.question, ai: { text: t('kompas-zoekt-het-op', lang), source: lookedUp(live.tools, lang), followups: [], pending: true } });
  return { thread: thread.length ? thread : null, suggestions: suggestionsFor(lang, !thread.length), send, pending: live != null };
}

function suggestionsFor(lang: Lang, empty: boolean): string[] {
  return empty
    ? [
        t('waar-ging-mijn-geld-heen-deze-periode', lang),
        t('wat-als-ik-de-sportschool-opzeg', lang),
        t('hoeveel-gaf-ik-uit-aan-snacks', lang),
        t('waar-gaf-ik-in-boodschappen-het-meest-aan-uit-en', lang),
      ]
    : [
        t('waar-ging-mijn-geld-heen-deze-periode', lang),
        t('wat-als-ik-de-sportschool-opzeg', lang),
        t('waar-gaf-ik-in-boodschappen-het-meest-aan-uit', lang),
      ];
}

function demoChat(lang: Lang, empty: boolean): Pick<ChatModel, 'thread' | 'suggestions'> {
  return {
    thread: empty
      ? null
      : [
          {
            me: t('waar-ging-mijn-geld-heen-deze-periode', lang),
            ai: {
              figureCents: demoAnalytics.variableHeadlineCents,
              meta: `${t('variabel-deze-periode', lang)} · ${deltaVsLastPeriod(formatCents(demoAnalytics.variableHeadlineCents - demoAnalytics.variablePrevHeadlineCents, { sign: 'plus', whole: true }), lang)}`,
              chart: { kind: 'stack' },
              text: t('je-variabele-uitgaven-waren-eur-642-eur-120-meer', lang),
              source: t('opgezocht-periodeoverzicht', lang),
              followups: [{ label: t('stijgers-en-dalers', lang), route: '/insights/movers' }, { label: t('vergelijk-met-vorige-periode', lang) }],
            },
          },
          {
            me: t('hoeveel-gaf-ik-uit-aan-snacks', lang),
            ai: {
              figureCents: demoAnalytics.snacks.cents,
              meta: t('snacks-drank-3-bonnen-23-van-je-boodschappen', lang),
              chart: { kind: 'mini', rows: demoAnalytics.snacks.stores.map((r) => ({ ...r, colorKey: 'boodschappen' })) },
              text: t('eur-71-aan-snacks-en-drank-op-3-bonnen-deze-peri', lang),
              source: t('opgezocht-bonnen-deze-periode', lang),
              followups: [{ label: t('per-bon', lang) }, { label: t('bekijk-boodschappen', lang), route: '/insights/groceries' }],
            },
          },
        ],
    // prototype/parts/1-head.html Screen/Chat has 3 suggestions (the running thread already answered
    // the 4th, "Hoeveel gaf ik uit aan snacks?"); Screen/Chat-Empty has all 4 (nothing asked yet).
    suggestions: suggestionsFor(lang, empty),
  };
}

// prototype/parts/4c-extra-screens.html Screen/Chat-Live (`/chat?state=live&demo=1`): a model's answer (no
// figure card) and a question still in progress, its AI bubble showing "Kompas zoekt het op…" with the
// tool looked up so far. Nothing has answered the running thread's suggestions, so the 3 of Screen/Chat.
function demoLiveChat(lang: Lang): Pick<ChatModel, 'thread' | 'suggestions'> {
  return {
    thread: [
      {
        me: t('hoeveel-gaf-ik-vorige-periode-uit-aan-snacks', lang),
        ai: { text: t('vorige-periode-gaf-je-eur-41-20-uit-aan-snacks-o', lang), source: t('opgezocht-bonnen-deze-periode', lang), followups: [] },
      },
      {
        me: t('zet-een-koptelefoon-van-eur-249-op-mijn-wensenli', lang),
        ai: { text: t('kompas-zoekt-het-op', lang), source: t('opgezocht-wensenlijst', lang), followups: [], pending: true },
      },
    ],
    suggestions: suggestionsFor(lang, false),
  };
}

function openDemoConfirm(lang: Lang) {
  const { openDialog, closeDialog } = useOverlay.getState();
  openDialog('chat-confirm', {
    title: t('op-je-wensenlijst-zetten', lang),
    body: t('koptelefoon-eur-249-00-chat-verandert-alleen-iet', lang),
    actions: [
      { label: t('annuleren', lang), variant: 'secondary' as const, autofocus: true, onPress: closeDialog },
      { label: t('toestaan', lang), variant: 'primary' as const, onPress: closeDialog },
    ],
  });
}
