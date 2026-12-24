import type { Db } from '@/data/db';
import { loadAnalyticsInput } from '@/data/repos/analytics';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { getSetting, setSetting } from '@/data/repos/settings';
import { listSalaryDates } from '@/data/repos/engineInputs';
import { alerts } from '@/data/schema';
import { and, desc, eq } from 'drizzle-orm';
import { cycleContaining } from '@/engine/cycle';
import { addDays } from '@/lib/dateMath';
import { listCategories } from '@/data/repos/transactions';
import { cycleQuantities } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';
import { compare, movers } from '@/engine/itemAnalytics';
import { trStored } from '@/i18n';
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
export const NARRATION_PROMPT_VERSION = 'narration@v3';
const MAX_SENTENCES = 8;
const LANGUAGE: Record<Lang, string> = { nl: 'Dutch', en: 'English', ar: 'Arabic' };
export type NarrationLlm = (messages: ModelMessage[]) => Promise<string>;

export interface NarrationInput {
  cycle_start: string;
  cycle_end: string;
  variable_cents: number;
  previous_variable_cents: number;
  delta_cents: number;
  categories: { category: string; cents: number; previous_cents: number; delta_cents: number }[];
  movers_up: { label: string; category?: string; total_cents: number; delta_cents: number }[];
  movers_down: { label: string; category?: string; total_cents: number; delta_cents: number }[];
}

export async function narrationInput(db: Db, cycle: Cycle, previous: Cycle, lang: Lang = 'nl'): Promise<NarrationInput> {
  const [now, before] = [cycleQuantities(await loadCycleInputs(db, cycle)), cycleQuantities(await loadCycleInputs(db, previous))];
  const all = await listCategories(db);
  const variable = new Set(all.filter((c) => c.kind === 'variable').map((c) => c.key));
  const names = new Map(all.map((c) => [c.key, c.label]));
  const a = await loadAnalyticsInput(db, cycle);
  const rows = compare(a, a.current, a.current - 1, 'category', null).filter((r) => variable.has(r.key) && (r.aCents || r.bCents));
  const m = movers(a, a.current);
  const mover = (r: (typeof m.up)[number]) => ({ label: trStored(r.label, lang), category: trStored(names.get(r.categoryKey!) ?? r.categoryKey!, lang), total_cents: r.totalCents, delta_cents: r.deltaPrevCents });
  return {
    cycle_start: cycle.start, cycle_end: cycle.end,
    variable_cents: now.variableSpentCents, previous_variable_cents: before.variableSpentCents, delta_cents: now.variableSpentCents - before.variableSpentCents,
    categories: rows.sort((x, y) => y.aCents - x.aCents).slice(0, 8).map((r) => ({ category: trStored(r.label, lang), cents: r.aCents, previous_cents: r.bCents, delta_cents: r.deltaCents })),
    movers_up: m.up.slice(0, 3).map(mover),
    movers_down: m.down.slice(0, 3).map(mover),
  };
}

/** Sentences end at . ! or ? followed by a space or the end — "€ 1.234,56" is not a stop. */
export function countSentences(text: string): number {
  const t = text.trim();
  return t ? t.split(/[.!?](?:\s+|$)/).filter((s) => s.trim()).length : 0;
}

/** The system prompt; `digits` defaults to the owner's choice (src/lib/money.ts). */
export function narrationPrompt(lang: Lang, digits?: Digits): string {
  return `Explain where the owner's money went this pay cycle compared with the previous one, in ${LANGUAGE[lang]}.
Use only numbers present in the input, written as euros (12345 cents → ${formatCents(12345, { lang, digits })}). Do not add causes, advice, or judgement. Max ${MAX_SENTENCES} sentences.`;
}

/** M8 (Jev everywhere): prose the tone guard blocks is dropped too. */
export async function explainWhereMoneyWent(db: Db, input: NarrationInput, lang: Lang, llm?: NarrationLlm, opts: { classifierFetch?: typeof fetch } = {}): Promise<string | null> {
  return (await narrate(db, input, lang, llm, opts)).prose;
}

/** `rejected`: the model answered and the checks refused it (asking again with the same data would repeat it); a model error is not. */
async function narrate(db: Db, input: NarrationInput, lang: Lang, llm?: NarrationLlm, opts: { classifierFetch?: typeof fetch } = {}): Promise<{ prose: string | null; rejected: boolean }> {
  const system = narrationPrompt(lang);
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

/** The cycle's narration, asked once per cycle, language and data (kept in settings); null when there is none. */
export async function narrationFor(db: Db, cycle: Cycle, previous: Cycle, lang: Lang, llm?: NarrationLlm): Promise<string | null> {
  const input = await narrationInput(db, cycle, previous, lang);
  // The prompt is part of the key: a new prompt version or another digits choice asks again (English first, Task 5).
  const hash = hashOf(narrationPrompt(lang) + JSON.stringify(input));
  const key = `narration:${cycle.start}:${lang}`;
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
  const salaryDates = await listSalaryDates(db);
  const closed = cycleContaining(payday, payload.start, salaryDates);
  const prose = await narrationFor(db, closed, cycleContaining(payday, addDays(closed.start, -1), salaryDates), lang, llm);
  if (!prose) return false;
  const first = prose.split(/(?<=[.!?])\s+/)[0].trim();
  await db.update(alerts).set({ payloadJson: JSON.stringify({ ...payload, [key]: first }) }).where(eq(alerts.id, row.id));
  return true;
}
