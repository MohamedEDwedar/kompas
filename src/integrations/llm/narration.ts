import type { Db } from '@/data/db';
import { loadAnalyticsInput } from '@/data/repos/analytics';
import { listSalaryDates } from '@/data/repos/engineInputs';
import { categoryTotals, firstBooking, moneyTotals } from '@/data/repos/money';
import { getSetting, setSetting } from '@/data/repos/settings';
import { alerts } from '@/data/schema';
import { and, desc, eq } from 'drizzle-orm';
import { listCategories } from '@/data/repos/transactions';
import { movers, type AnalyticsInput } from '@/engine/itemAnalytics';
import { resolvePeriod, THIS_PERIOD, type ResolvedPeriod } from '@/engine/period';
import { trStored } from '@/i18n';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamDay } from '@/lib/dateMath';
import { log } from '@/lib/log';
import { formatCents } from '@/lib/money';
import type { Digits, Lang } from '@/state/session';
import { generate, system as systemMessage, user, type ModelMessage } from '@/integrations/model';
import { validateNumbers } from './validateNumbers';
import { passesToneGuard } from './toneGuard';

// Phase 8 Task 9 (build spec §26.4, §27.7): "Waar ging het geld heen?" — the model gets only the analytics JSON
// and may only restate it. Prose quoting an amount the input lacks, or longer than 8 sentences, is dropped and
// the screen keeps its own table of numbers.
// v2 (English first): the amount example is in the owner's own notation, from the formatter.
// v4: an open period is compared with the same days of the one before, or with nothing.
export const NARRATION_PROMPT_VERSION = 'narration@v4';
const MAX_SENTENCES = 8;
const LANGUAGE: Record<Lang, string> = { nl: 'Dutch', en: 'English', ar: 'Arabic' };
export type NarrationLlm = (messages: ModelMessage[]) => Promise<string>;

/** What the period is compared with: the same days of the one before (an open period), that whole one, or nothing. */
export type NarrationSpan = 'days' | 'whole' | 'none';

export interface NarrationInput {
  cycle_start: string;
  cycle_end: string;
  /** Absent when nothing can be compared, and then so is every previous amount. */
  compared_with?: 'the same days last period' | 'the previous period';
  variable_cents: number;
  previous_variable_cents?: number;
  delta_cents?: number;
  categories: { category: string; cents: number; previous_cents?: number; delta_cents?: number }[];
  movers_up: { label: string; category?: string; total_cents: number; delta_cents: number }[];
  movers_down: { label: string; category?: string; total_cents: number; delta_cents: number }[];
}

const spanOf = (i: NarrationInput): NarrationSpan => (!i.compared_with ? 'none' : i.compared_with === 'the previous period' ? 'whole' : 'days');

/**
 * The period's figures as Money and What changed read them (the same readers, the same compared days `p.compare`), so
 * the summary under those rows never says something else. `loaded`: the period's analytics input, when the caller has it.
 */
export async function narrationInput(db: Db, p: ResolvedPeriod, lang: Lang = 'nl', loaded?: AnalyticsInput): Promise<NarrationInput> {
  const [totals, rows, all, a] = await Promise.all([moneyTotals(db, p), categoryTotals(db, p), listCategories(db), loaded ?? loadAnalyticsInput(db, p.cycle)]);
  const names = new Map(all.map((c) => [c.key, c.label]));
  // An open period takes the one before it only to the same day, as What changed's Rising does.
  const counted = (r: { cycleIdx: number; date: string }) => !p.open || r.cycleIdx !== a.current - 1 || r.date <= p.compare.end;
  const m = p.compares ? movers({ ...a, transactions: a.transactions.filter(counted), items: a.items.filter(counted) }, a.current) : { up: [], down: [] };
  const mover = (r: (typeof m.up)[number]) => ({ label: trStored(r.label, lang), category: trStored(names.get(r.categoryKey!) ?? r.categoryKey!, lang), total_cents: r.totalCents, delta_cents: r.deltaPrevCents });
  const now = totals.now.outVariableCents, before = totals.before.outVariableCents;
  const sent = rows.filter((r) => r.kind === 'variable' && (r.cents !== 0 || (p.compares && r.beforeCents !== 0))).slice(0, 8);
  // Movers come from receipts too: one of a category that had no payment of its own is in no figure that is sent.
  const inSent = (r: (typeof m.up)[number]) => sent.some((c) => c.key === (r.categoryKey ?? CATEGORY_KEY.other));
  return {
    cycle_start: p.cycle.start, cycle_end: p.cycle.end,
    ...(p.compares && { compared_with: p.open ? 'the same days last period' as const : 'the previous period' as const }),
    variable_cents: now,
    ...(p.compares && { previous_variable_cents: before, delta_cents: now - before }),
    categories: sent.map((r) => ({ category: trStored(r.label, lang), cents: r.cents, ...(p.compares && { previous_cents: r.beforeCents, delta_cents: r.deltaCents }) })),
    movers_up: m.up.filter(inSent).slice(0, 3).map(mover),
    movers_down: m.down.filter(inSent).slice(0, 3).map(mover),
  };
}

/** Sentences end at . ! or ? followed by a space or the end — "€ 1.234,56" is not a stop. */
export function countSentences(text: string): number {
  const t = text.trim();
  return t ? t.split(/[.!?](?:\s+|$)/).filter((s) => s.trim()).length : 0;
}

const ASKS: Record<NarrationSpan, (language: string) => string> = {
  days: (l) => `Explain where the owner's money went this pay cycle so far, compared with the same days last period, in ${l}.`,
  whole: (l) => `Explain where the owner's money went this pay cycle compared with the previous one, in ${l}.`,
  none: (l) => `Explain where the owner's money went this pay cycle, in ${l}. Nothing can be compared with an earlier period.`,
};

/** The system prompt; `digits` defaults to the owner's choice (src/lib/money.ts). */
export function narrationPrompt(lang: Lang, digits?: Digits, span: NarrationSpan = 'whole'): string {
  return `${ASKS[span](LANGUAGE[lang])}
Use only numbers present in the input, written as euros (12345 cents → ${formatCents(12345, { lang, digits })}). Do not add causes, advice, or judgement. Max ${MAX_SENTENCES} sentences.`;
}

/** M8 (Jev everywhere): prose the tone guard blocks is dropped too. */
export async function explainWhereMoneyWent(db: Db, input: NarrationInput, lang: Lang, llm?: NarrationLlm, opts: { classifierFetch?: typeof fetch } = {}): Promise<string | null> {
  return (await narrate(db, input, lang, llm, opts)).prose;
}

/** `rejected`: the model answered and the checks refused it (asking again with the same data would repeat it); a model error is not. */
async function narrate(db: Db, input: NarrationInput, lang: Lang, llm?: NarrationLlm, opts: { classifierFetch?: typeof fetch } = {}): Promise<{ prose: string | null; rejected: boolean }> {
  const system = narrationPrompt(lang, undefined, spanOf(input));
  // Narration shares the `explain` task's model and llm_calls name; its prompt version tells them apart.
  const call = llm ?? (async (msgs: ModelMessage[]) => (await generate(db, { task: 'explain', promptVersion: NARRATION_PROMPT_VERSION, messages: msgs, output: 'text', maxTokens: 500 })).text);
  try {
    const prose = (await call([systemMessage(system), user(JSON.stringify(input))])).trim();
    if (prose && countSentences(prose) <= MAX_SENTENCES && validateNumbers(prose, input)) {
      if (await passesToneGuard(db, prose, lang, opts)) return { prose, rejected: false };
    } else log.warn('narration: discarded (unknown amount or too long)');
    return { prose: null, rejected: true };
  } catch (e) {
    log.info('narration: no model prose', String(e).slice(0, 80));
    return { prose: null, rejected: false };
  }
}

const hashOf = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

/** The period's narration, asked once per period, language and data (kept in settings); null when there is none. */
export async function narrationFor(db: Db, p: ResolvedPeriod, lang: Lang, llm?: NarrationLlm, loaded?: AnalyticsInput): Promise<string | null> {
  const input = await narrationInput(db, p, lang, loaded);
  // The prompt is part of the key: a new prompt version or another digits choice asks again (English first, Task 5).
  const hash = hashOf(NARRATION_PROMPT_VERSION + narrationPrompt(lang, undefined, spanOf(input)) + JSON.stringify(input));
  const key = `narration:${p.cycle.start}:${lang}`;
  const cached = await getSetting<{ hash: string; prose: string | null }>(db, key);
  if (cached?.hash === hash) return cached.prose; // a refused answer is remembered too: no model call per sync until the data changes
  const { prose, rejected } = await narrate(db, input, lang, llm);
  if (prose || rejected) await setSetting(db, key, { hash, prose });
  return prose;
}

/**
 * Deferred item 3: the latest "periode gesloten" alert gets the closed period's narration — its first sentence, in
 * the app's language — asked after a sync so the sync never waits on a model. Returns whether the alert changed.
 */
export async function narrateClosedCycle(db: Db, lang: Lang, now: Date, llm?: NarrationLlm): Promise<boolean> {
  const [row] = await db.select().from(alerts).where(and(eq(alerts.kind, 'cycle_summary'))).orderBy(desc(alerts.id)).limit(1);
  if (!row || Date.parse(row.createdAt) < now.getTime() - 14 * 86_400_000) return false;
  // Kept flat (narration_nl, narration_en, narration_ar): an alert payload holds plain values only.
  const payload = JSON.parse(row.payloadJson) as Record<string, unknown>;
  const key = `narration_${lang}`;
  if (typeof payload.start !== 'string' || payload[key]) return false;
  const payday = await getSetting<number>(db, 'payday');
  const env = { payday: payday ?? null, today: amsterdamDay(now), salaryDates: await listSalaryDates(db), firstBooking: await firstBooking(db) };
  // Back to the closed period (the alert is at most 14 days old): a closed one is compared with the whole one before it.
  let closed = resolvePeriod(THIS_PERIOD, env);
  for (let offset = -1; offset >= -3 && closed.cycle.start > payload.start; offset--) closed = resolvePeriod({ kind: 'cycle', offset }, env);
  const prose = await narrationFor(db, closed, lang, llm);
  if (!prose) return false;
  const first = prose.split(/(?<=[.!?])\s+/)[0].trim();
  await db.update(alerts).set({ payloadJson: JSON.stringify({ ...payload, [key]: first }) }).where(eq(alerts.id, row.id));
  return true;
}
