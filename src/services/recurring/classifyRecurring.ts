import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, transactions } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { assignRoles, type Candidate, type KnownIncome } from '@/engine/recurring';
import { engineFor } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { descriptionSamples, withheldName } from '@/integrations/ai/samples';
import { personNamedKeys } from '@/services/stores/identity';
import { band, classifyBatched, partialAnswers, type Answer, type ChoiceAnswer } from '@/integrations/classifier';
import { log } from '@/lib/log';
import type { ContractGuess } from '@/engine/fixedContract';
import { contractQuestion, DATES_SHOWN, INCOME_ROLE, kindQuestion, NOT_A_FIXED_COST, RECURRING_JEV_VERSION, RECURRING_TASK, type RecurringKind } from './recurringQuestions';

// H1 (Jev everywhere, spec §2): the classifier says what kind of recurring payment or income each new candidate is.
// Code keeps the detection, the amounts and the flow; the owner still confirms everything. Without a key (engineFor)
// or when the classifier fails nothing is known and the candidates are today's (there is no model prompt for this task).

export { RECURRING_TASK };

export interface RecurringAnswer { kind: RecurringKind; kindConfidence: number; contract: ContractGuess | null; contractConfidence: number | null }

/** A candidate's id across both queues: `commitment:<merchantKey>` or `income:<merchantKey>`. */
export const candidateId = (c: Pick<Candidate, 'kind' | 'merchantKey'>) => `${c.kind}:${c.merchantKey}`;

// An answer is kept per candidate until a newer payment arrives (or the wording changes): a sync asks only about
// candidates that are new or have moved on.
const CACHE = 'recurring.jev.';
interface Cached extends RecurringAnswer { lastSeen: string; version: string }

const eur = (cents: number) => Math.round(cents) / 100;
type Choice = ChoiceAnswer<RecurringKind>;

/**
 * The classifier's kind (and, for payments, the kind of contract) per candidate, in one fan-out request per batch. The state per
 * candidate: the payee name (NAME_WITHHELD when it may be a person's), its category key, cadence,
 * median amount in euros, the latest dates and two PII-stripped descriptions. Empty without a key; on a failure the
 * answers gathered so far (a refused key is marked by classify, so later syncs skip the classifier).
 */
export async function classifyRecurring(db: Db, candidates: Candidate[], opts: { fetchImpl?: typeof fetch } = {}): Promise<Map<string, RecurringAnswer>> {
  const out = new Map<string, RecurringAnswer>();
  if (!candidates.length || (await engineFor(db, RECURRING_TASK)) !== 'classifier') return out;

  const ask: Candidate[] = [];
  for (const c of candidates) {
    const hit = await getSetting<Cached>(db, CACHE + candidateId(c));
    if (hit && hit.version === RECURRING_JEV_VERSION && hit.lastSeen === c.lastSeen) out.set(candidateId(c), { kind: hit.kind, kindConfidence: hit.kindConfidence, contract: hit.contract, contractConfidence: hit.contractConfidence });
    else ask.push(c);
  }
  if (!ask.length) return out;

  const keys = [...new Set(ask.map((c) => c.merchantKey))];
  const rows = await db.select({ merchantKey: transactions.merchantKey, descriptionRaw: transactions.descriptionRaw, displayName: transactions.displayName, amountCents: transactions.amountCents }).from(transactions).where(inArray(transactions.merchantKey, keys));
  const catKey = new Map((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.id, c.key]));
  const people = personNamedKeys(rows);
  const items = ask.map((c) => {
    const direction = c.kind === 'commitment' ? 'out' : 'in';
    const mine = rows.filter((r) => r.merchantKey === c.merchantKey && (direction === 'out' ? r.amountCents < 0 : r.amountCents > 0));
    // A private person's name never leaves the phone: only a business's of a payee known by its account, or by the name of a transfer.
    const name = (c.merchantKey.startsWith('iban:') && !c.displayName) || withheldName(c.merchantKey, c.displayName, people) ? NAME_WITHHELD : c.displayName;
    return {
      c,
      direction,
      state: {
        name,
        direction,
        category: c.suggestedCategoryId == null ? null : catKey.get(c.suggestedCategoryId) ?? null,
        cadence: c.cadence,
        amount: eur(c.medianAmountCents),
        dates: c.seen.slice(0, DATES_SHOWN),
        descriptions: descriptionSamples(c.merchantKey, mine, people),
      },
      questions: (path: string) => ({ [path]: kindQuestion(path, direction), ...(direction === 'out' && { [`${path}_contract`]: contractQuestion(path) }) }),
    };
  });
  const pathOf = (_: unknown, i: number) => `r${i}`;
  const answers: Record<string, Answer> = {};
  try {
    Object.assign(answers, await classifyBatched(db, { task: RECURRING_TASK, promptVersion: RECURRING_JEV_VERSION }, items, pathOf, { fetch: opts.fetchImpl }));
  } catch (e) {
    log.warn('recurringKind: jev failed', String(e).slice(0, 120));
    Object.assign(answers, partialAnswers(e));
  }
  for (const [i, it] of items.entries()) {
    const a = answers[pathOf(it, i)] as Choice | undefined;
    if (!a) continue;
    const contract = answers[`${pathOf(it, i)}_contract`] as ChoiceAnswer<ContractGuess> | undefined;
    const answer: RecurringAnswer = { kind: a.choice, kindConfidence: a.confidence, contract: contract?.choice ?? null, contractConfidence: contract?.confidence ?? null };
    out.set(candidateId(it.c), answer);
    await setSetting<Cached>(db, CACHE + candidateId(it.c), { ...answer, lastSeen: it.c.lastSeen, version: RECURRING_JEV_VERSION });
  }
  return out;
}

/**
 * The answers applied (spec §2 H1): a payment the classifier is sure (act, ≥ 0.80) is a transfer to a person, to own savings or
 * regular shopping is withdrawn from the fixed costs; every answer rides on its candidate (the "sure" flag needs
 * it at ≥ 0.80, planWrite.detectedJsonOf); income roles follow the kinds at ≥ 0.80, the rest the month rules.
 * With no answers the candidates are returned as they are.
 */
export function applyRecurringKinds(cs: Candidate[], answers: Map<string, RecurringAnswer>): { keep: Candidate[]; withdrawn: Candidate[] } {
  if (!answers.size) return { keep: cs, withdrawn: [] };
  const sure = (c: Candidate) => {
    const a = answers.get(candidateId(c));
    return a && band(RECURRING_TASK, a.kindConfidence) === 'act' ? a : undefined;
  };
  const keep: Candidate[] = [];
  const withdrawn: Candidate[] = [];
  for (const c of cs) {
    const a = answers.get(candidateId(c));
    if (a) c.jev = { kind: a.kind, kindConfidence: a.kindConfidence, contract: a.contract, contractConfidence: a.contractConfidence };
    const s = sure(c);
    if (c.kind === 'commitment' && s && NOT_A_FIXED_COST.has(s.kind)) withdrawn.push(c);
    else keep.push(c);
  }
  const known = (c: Candidate): KnownIncome | null => {
    const s = sure(c);
    if (!s) return null;
    return s.kind === 'salary' ? 'salary' : INCOME_ROLE[s.kind] ?? 'other';
  };
  assignRoles(keep, known);
  return { keep, withdrawn };
}
