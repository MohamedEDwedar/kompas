import { and, desc, eq, gt, inArray, isNull, like, lt, or } from 'drizzle-orm';
import { amsterdamDay } from '@/lib/dateMath';
import type { Db } from '../db';
import { budgets, categories, commitments, goals, incomeSources, provisions, settings, transactions } from '../schema';
import { setSetting } from './settings';
import { categoryIdByKey } from './categories';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { ensureBufferGoal } from './buffer';
import { provisionsFromCalendar, seedCalendar } from './calendar';
import { getClock } from '@/lib/clock';
import { recordLocalChange } from '@/sharing/record';
import { syncCommitmentSplit } from './split';
import type { Candidate } from '@/engine/recurring';
import { band } from '@/engine/bands';
import { RECURRING_TASK } from '@/engine/classifierTasks';

// Phase 2: the confirm queue and the writes behind the Plan sheets. The queue is simply the unconfirmed
// rows of `commitments` and `income_sources` (phone spec §10.3); a dismissed merchant is remembered as
// settings `recurring.dismissed.<kind>:<merchantKey>` so detection never proposes it again.
export type CandidateKind = 'commitment' | 'income';
const DISMISSED = 'recurring.dismissed.';
const SURE = 0.8;

// detectedJson keeps the shape the Plan screens already read ({ seen: count, lastSeen, sure }) plus the
// detector's own facts. H1 (Jev everywhere): with the classifier's kind answer, "sure" also needs the kind at the
// recurringKind act band (config/classifier.json),
// and the answer is kept with the row; without one the JSON is as before.
export function detectedJsonOf(c: Candidate): string {
  const sure = c.confidence >= SURE && (!c.jev || band(RECURRING_TASK, c.jev.kindConfidence) === 'act');
  const jev = c.jev && { kind: c.jev.kind, kindConfidence: c.jev.kindConfidence, contract: c.jev.contract, contractConfidence: c.jev.contractConfidence };
  return JSON.stringify({ seen: c.occurrences, lastSeen: c.lastSeen, sure, confidence: c.confidence, dates: c.seen, medianAmountCents: c.medianAmountCents, role: c.role, ...jev });
}


export async function listDismissedKeys(db: Db): Promise<Set<string>> {
  const rows = await db.select({ key: settings.key }).from(settings).where(like(settings.key, `${DISMISSED}%`));
  return new Set(rows.map((r) => r.key.slice(DISMISSED.length)));
}

/** `commitment:<merchantKey>` / `income:<merchantKey>` of every row the owner confirmed: never asked about again. */
export async function listConfirmedKeys(db: Db): Promise<Set<string>> {
  const fixed = await db.select({ key: commitments.merchantKey }).from(commitments).where(eq(commitments.confirmed, 1));
  const income = await db.select({ key: incomeSources.merchantKey }).from(incomeSources).where(eq(incomeSources.confirmed, 1));
  return new Set([...fixed.filter((r) => r.key).map((r) => `commitment:${r.key}`), ...income.filter((r) => r.key).map((r) => `income:${r.key}`)]);
}

/**
 * H1: a proposal that turned out not to be a fixed cost (a transfer to a person, own savings, regular shopping) leaves
 * the confirm queue. Only unconfirmed rows go, and nothing is marked dismissed: detection may propose it again.
 */
export async function withdrawCandidates(db: Db, cs: Pick<Candidate, 'merchantKey'>[]): Promise<number> {
  const keys = [...new Set(cs.map((c) => c.merchantKey))];
  if (!keys.length) return 0;
  return (await db.delete(commitments).where(and(inArray(commitments.merchantKey, keys), eq(commitments.confirmed, 0))).returning({ id: commitments.id })).length;
}

const sameName = (a: string, b: string) => {
  const n = (x: string) => x.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
  const [x, y] = [n(a), n(b)];
  return x.length > 0 && (x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x))));
};
async function adoptManual(db: Db, c: Candidate) {
  const manual = await db.select().from(commitments).where(and(isNull(commitments.merchantKey), eq(commitments.confirmed, 1), eq(commitments.active, 1)));
  const hit = manual.find((m) => sameName(m.label, c.displayName));
  if (!hit) return undefined;
  await db.update(commitments).set({ merchantKey: c.merchantKey }).where(eq(commitments.id, hit.id));
  return { ...hit, merchantKey: c.merchantKey };
}

// Unconfirmed rows follow the newest detection; a confirmed row keeps the owner's values and only learns
// when it was last seen. New keys become unconfirmed rows; dismissed keys are skipped.
export async function upsertCandidates(db: Db, cs: Candidate[], dismissed: Set<string>): Promise<{ inserted: number; updated: number }> {
  let inserted = 0;
  let updated = 0;
  const overig = await categoryIdByKey(db, CATEGORY_KEY.other);
  for (const c of cs) {
    if (dismissed.has(`${c.kind}:${c.merchantKey}`)) continue;
    const detectedJson = detectedJsonOf(c);
    if (c.kind === 'commitment') {
      let row: typeof commitments.$inferSelect | undefined = (await db.select().from(commitments).where(eq(commitments.merchantKey, c.merchantKey)))[0];
      // A fixed cost the owner entered by hand has no merchant key; one with the same name takes this
      // merchant's key instead of the merchant being proposed next to it.
      if (!row) row = await adoptManual(db, c);
      if (!row) {
        const categoryId = c.suggestedCategoryId ?? overig;
        if (categoryId == null) continue;
        await db.insert(commitments).values({ label: c.displayName, amountCents: c.medianAmountCents, cadence: c.cadence, dueDay: c.typicalDay, dueMonth: c.typicalMonth, categoryId, confirmed: 0, active: 1, detectedJson, merchantKey: c.merchantKey, lastSeen: c.lastSeen });
        inserted++;
      } else if (!row.confirmed) {
        await db.update(commitments).set({ amountCents: c.medianAmountCents, cadence: c.cadence, dueDay: c.typicalDay, dueMonth: c.typicalMonth, detectedJson, lastSeen: c.lastSeen }).where(eq(commitments.id, row.id));
        await syncCommitmentSplit(db, row.id, getClock()()); // a detected change of a shared cost reaches its split (COR3)
        updated++;
      } else if (row.lastSeen !== c.lastSeen) {
        await db.update(commitments).set({ lastSeen: c.lastSeen }).where(eq(commitments.id, row.id));
      }
    } else {
      const cadence = c.cadence === 'quarterly' ? null : c.cadence; // income has no quarterly cadence
      if (!cadence) continue;
      const [row] = await db.select().from(incomeSources).where(eq(incomeSources.merchantKey, c.merchantKey));
      if (!row) {
        await db.insert(incomeSources).values({ label: c.displayName, amountCents: c.medianAmountCents, cadence, dayOfMonth: c.typicalDay, month: c.typicalMonth, isPrimary: 0, confirmed: 0, active: 1, detectedJson, merchantKey: c.merchantKey, lastSeen: c.lastSeen });
        inserted++;
      } else if (!row.confirmed) {
        await db.update(incomeSources).set({ amountCents: c.medianAmountCents, cadence, dayOfMonth: c.typicalDay, month: c.typicalMonth, detectedJson, lastSeen: c.lastSeen }).where(eq(incomeSources.id, row.id));
        updated++;
      } else if (row.lastSeen !== c.lastSeen) {
        await db.update(incomeSources).set({ lastSeen: c.lastSeen }).where(eq(incomeSources.id, row.id));
      }
    }
  }
  return { inserted, updated };
}

export interface CandidatePatch {
  label?: string;
  amountCents?: number;
  cadence?: 'monthly' | 'quarterly' | 'yearly';
  day?: number | null;
  month?: number | null;
  categoryId?: number;
  // Income only: the owner's "Dit is mijn hoofdinkomen" switch; unset follows the detector's role.
  makePrimary?: boolean;
}

export async function confirmCandidate(db: Db, kind: CandidateKind, id: number, patch: CandidatePatch = {}): Promise<void> {
  if (kind === 'commitment') {
    await db.update(commitments).set({
      confirmed: 1,
      ...(patch.label != null && { label: patch.label }),
      ...(patch.amountCents != null && { amountCents: patch.amountCents }),
      ...(patch.cadence && { cadence: patch.cadence }),
      ...(patch.day !== undefined && { dueDay: patch.day }),
      ...(patch.month !== undefined && { dueMonth: patch.month }),
      ...(patch.categoryId != null && { categoryId: patch.categoryId }),
    }).where(eq(commitments.id, id));
    await ensureBufferGoal(db); // a Buffer still at target 0 takes its target from the fixed costs
    await linkRecurringTransactions(db);
    await syncCommitmentSplit(db, id, getClock()()); // an edit in the confirm sheet re-records a shared cost's split
    return;
  }
  const cadence = patch.cadence === 'quarterly' ? undefined : patch.cadence;
  const [before] = await db.select({ detectedJson: incomeSources.detectedJson }).from(incomeSources).where(eq(incomeSources.id, id));
  await db.update(incomeSources).set({
    confirmed: 1,
    ...(patch.label != null && { label: patch.label }),
    ...(patch.amountCents != null && { amountCents: patch.amountCents }),
    ...(cadence && { cadence }),
    ...(patch.day !== undefined && { dayOfMonth: patch.day }),
    ...(patch.month !== undefined && { month: patch.month }),
  }).where(eq(incomeSources.id, id));
  // The detector's main income (or the sheet's "Dit is mijn hoofdinkomen") becomes the payday source.
  if (patch.makePrimary ?? roleOf(before?.detectedJson ?? null) === 'primary-income') await setPrimaryIncome(db, id);
  await linkRecurringTransactions(db);
}

const roleOf = (json: string | null) => {
  try {
    return (JSON.parse(json ?? '{}') as { role?: string }).role ?? null;
  } catch {
    return null;
  }
};

export async function dismissCandidate(db: Db, kind: CandidateKind, id: number): Promise<void> {
  const table = kind === 'commitment' ? commitments : incomeSources;
  const [row] = await db.select({ merchantKey: table.merchantKey }).from(table).where(eq(table.id, id));
  if (row?.merchantKey) await setSetting(db, `${DISMISSED}${kind}:${row.merchantKey}`, true);
  await db.delete(table).where(eq(table.id, id));
}

// The stored flag decides (it may be false at a high formula confidence, H1); rows without one fall back to it.
const sureOf = (json: string | null) => {
  try {
    const d = JSON.parse(json ?? '{}') as { sure?: boolean; confidence?: number };
    return typeof d.sure === 'boolean' ? d.sure : (d.confidence ?? 0) >= SURE;
  } catch {
    return false;
  }
};

// "Bevestig alles met hoge zekerheid": every unconfirmed, active row the detector was sure about.
export async function confirmAllSure(db: Db): Promise<number> {
  let n = 0;
  for (const table of [commitments, incomeSources] as const) {
    const rows = await db.select({ id: table.id, detectedJson: table.detectedJson }).from(table).where(and(eq(table.confirmed, 0), eq(table.active, 1)));
    const sure = rows.filter((r) => sureOf(r.detectedJson));
    const ids = sure.map((r) => r.id);
    if (ids.length) await db.update(table).set({ confirmed: 1 }).where(inArray(table.id, ids));
    n += ids.length;
    // The main income among them sets the payday, as a single confirm would.
    if (table === incomeSources) {
      const primary = sure.find((r) => roleOf(r.detectedJson) === 'primary-income');
      if (primary) await setPrimaryIncome(db, primary.id);
    }
  }
  if (n) {
    await ensureBufferGoal(db);
    await linkRecurringTransactions(db);
  }
  return n;
}

// ---- Income --------------------------------------------------------------------------------------
export interface IncomeInput {
  id?: number;
  label: string;
  amountCents: number;
  cadence: 'monthly' | 'fourweekly' | 'yearly' | 'once';
  // Every 4 weeks: a known payment date (any); without one the row's own, its latest credit, or the day in this month.
  anchorDate?: string | null;
  dayOfMonth: number | null;
  month: number | null;
  makePrimary?: boolean;
}

// The main income sets the payday (phone spec §15.2); only one source is primary. The Buffer goal (F21)
// and the calendar's provisions (F22) follow as soon as there is a main income.
export async function setPrimaryIncome(db: Db, id: number): Promise<void> {
  await db.update(incomeSources).set({ isPrimary: 0 });
  await db.update(incomeSources).set({ isPrimary: 1, confirmed: 1 }).where(eq(incomeSources.id, id));
  const [row] = await db.select({ day: incomeSources.dayOfMonth }).from(incomeSources).where(eq(incomeSources.id, id));
  if (row?.day != null) await setSetting(db, 'payday', row.day);
  await ensureBufferGoal(db);
  // F22: with a payday the Dutch calendar and its potjes follow (both idempotent).
  await seedCalendar(db);
  await provisionsFromCalendar(db, getClock()());
}

// The payment date a 4-weekly income counts 28 days from (U3).
async function anchorFor(db: Db, input: IncomeInput): Promise<string | null> {
  if (input.cadence !== 'fourweekly') return null;
  if (input.anchorDate) return input.anchorDate;
  if (input.id != null) {
    const [own] = await db.select({ a: incomeSources.anchorDate }).from(incomeSources).where(eq(incomeSources.id, input.id));
    if (own?.a) return own.a;
    const [last] = await db.select({ d: transactions.bookingDate }).from(transactions).where(eq(transactions.incomeSourceId, input.id)).orderBy(desc(transactions.bookingDate)).limit(1);
    if (last) return last.d;
  }
  if (input.dayOfMonth == null) return null;
  const [y, m] = amsterdamDay(getClock()()).split('-').map(Number);
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(input.dayOfMonth, new Date(y, m, 0).getDate())).padStart(2, '0')}`;
}

export async function saveIncome(db: Db, input: IncomeInput): Promise<number> {
  const values = { label: input.label, amountCents: input.amountCents, cadence: input.cadence, anchorDate: await anchorFor(db, input), dayOfMonth: input.dayOfMonth, month: input.month, confirmed: 1 };
  let id = input.id;
  if (id != null) await db.update(incomeSources).set(values).where(eq(incomeSources.id, id));
  else id = (await db.insert(incomeSources).values({ ...values, isPrimary: 0, active: 1 }).returning({ id: incomeSources.id }))[0].id;
  if (input.makePrimary) await setPrimaryIncome(db, id);
  return id;
}

// ---- Commitments ---------------------------------------------------------------------------------
export interface CommitmentInput {
  id?: number;
  label: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  dueDay: number | null;
  dueMonth: number | null;
  categoryId: number;
}
export async function saveCommitment(db: Db, input: CommitmentInput): Promise<number> {
  const values = { label: input.label, amountCents: input.amountCents, cadence: input.cadence, dueDay: input.dueDay, dueMonth: input.dueMonth, categoryId: input.categoryId, confirmed: 1 };
  let id = input.id;
  if (id != null) await db.update(commitments).set(values).where(eq(commitments.id, id));
  else id = (await db.insert(commitments).values({ ...values, active: 1 }).returning({ id: commitments.id }))[0].id;
  await ensureBufferGoal(db);
  await syncCommitmentSplit(db, id, getClock()());
  return id;
}
// "Niet meer actief": out of the plan; earlier transactions keep their link.
export async function deactivateCommitment(db: Db, id: number): Promise<void> {
  await db.update(commitments).set({ active: 0 }).where(eq(commitments.id, id));
  await syncCommitmentSplit(db, id, getClock()()); // out of the plan: the shared cost's split is tombstoned
}

// ---- Provisions, goals, budgets ------------------------------------------------------------------
// Without a category a potje goes under 'sparen' (the calendar's potjes do too).
export type ProvisionKind = 'kosten' | 'inkomen' | 'admin'; // not a category key
export interface ProvisionInput { id?: number; label: string; annualAmountCents: number; nextDue: string | null; categoryId?: number; kind?: ProvisionKind }
export async function saveProvision(db: Db, input: ProvisionInput): Promise<number> {
  const categoryId = input.categoryId ?? (await categoryIdByKey(db, CATEGORY_KEY.savings)) ?? (await categoryIdByKey(db, CATEGORY_KEY.other));
  const values = { label: input.label, annualAmountCents: input.annualAmountCents, monthlySetAsideCents: Math.round(input.annualAmountCents / 12), nextDue: input.nextDue, ...(input.categoryId != null && { categoryId: input.categoryId }), ...(input.kind && { kind: input.kind }) };
  if (input.id != null) {
    await db.update(provisions).set(values).where(eq(provisions.id, input.id));
    return input.id;
  }
  if (categoryId == null) throw new Error('no category for a provision');
  return (await db.insert(provisions).values({ ...values, categoryId, active: 1 }).returning({ id: provisions.id }))[0].id;
}

export interface GoalInput { id?: number; label: string; targetCents: number; monthlyContributionCents: number; deadline: string | null; manualBalanceCents: number | null; savingsAccountId?: number | null }
export async function saveGoal(db: Db, input: GoalInput): Promise<number> {
  const shared = { label: input.label, targetCents: input.targetCents, monthlyContributionCents: input.monthlyContributionCents, deadline: input.deadline, manualBalanceCents: input.manualBalanceCents };
  const now = getClock()();
  const values = { ...shared, updatedAt: now.toISOString(), ...(input.savingsAccountId !== undefined && { savingsAccountId: input.savingsAccountId }) };
  if (input.id != null) {
    await db.update(goals).set(values).where(eq(goals.id, input.id));
    await recordLocalChange(db, 'goal', input.id, shared, now); // never the account link or the buffer flag
    return input.id;
  }
  const id = (await db.insert(goals).values({ ...values, isBuffer: 0, active: 1 }).returning({ id: goals.id }))[0].id;
  await recordLocalChange(db, 'goal', id, 'created', now);
  return id;
}

export async function setBudgetLimit(db: Db, categoryId: number, limitCents: number): Promise<void> {
  const [row] = await db.select({ id: budgets.id }).from(budgets).where(eq(budgets.categoryId, categoryId));
  if (row) await db.update(budgets).set({ limitCents }).where(eq(budgets.id, row.id));
  else await db.insert(budgets).values({ categoryId, limitCents, createdAt: new Date().toISOString() });
}

/**
 * Phase 8 (Wat als… "Maak dit mijn plan"): the goals' monthly total becomes `cents`, through the Buffer (goals
 * other than the Buffer keep theirs; the Buffer never goes below 0). Without a Buffer nothing changes.
 */
export async function setMonthlySavings(db: Db, cents: number): Promise<void> {
  const active = await db.select().from(goals).where(eq(goals.active, 1));
  const buffer = active.find((g) => g.isBuffer);
  if (!buffer) return;
  const others = active.filter((g) => g.id !== buffer.id).reduce((a, g) => a + g.monthlyContributionCents, 0);
  await db.update(goals).set({ monthlyContributionCents: Math.max(0, cents - others) }).where(eq(goals.id, buffer.id));
}

/** Phase 8 (Plan → Voorstel "Toepassen"): the accepted proposal's limits, by category key. */
export async function applyBudgetLimits(db: Db, changes: { key: string; limitCents: number }[]): Promise<void> {
  const cats = await db.select({ id: categories.id, key: categories.key }).from(categories);
  for (const c of changes) {
    const cat = cats.find((x) => x.key === c.key);
    if (!cat) throw new Error(`unknown category ${c.key}`);
    await setBudgetLimit(db, cat.id, c.limitCents);
  }
}

/**
 * U2, "Mark as fixed cost" / "Mark as income" on a transaction: an unconfirmed candidate made from the row (Plan > To
 * confirm asks the owner; nothing counts until then). A merchant already in the queue or confirmed returns its row
 * (once, not twice); an earlier "dismiss" of the merchant is lifted, the owner is asking for it now.
 */
export async function candidateFromTransaction(db: Db, txId: number, kind: CandidateKind): Promise<number | null> {
  const [t] = await db.select().from(transactions).where(eq(transactions.id, txId));
  if (!t) return null;
  const table = kind === 'commitment' ? commitments : incomeSources;
  const key = t.merchantKey || null;
  if (key) {
    const [row] = await db.select({ id: table.id }).from(table).where(eq(table.merchantKey, key)).limit(1);
    if (row) return row.id;
    await db.delete(settings).where(eq(settings.key, `${DISMISSED}${kind}:${key}`));
  }
  const label = t.displayName || t.counterpartyName || t.descriptionRaw.slice(0, 40);
  const day = Number(t.bookingDate.slice(8, 10));
  const detectedJson = JSON.stringify({ seen: 1, lastSeen: t.bookingDate, sure: false, manual: true });
  if (kind === 'income') {
    return (await db.insert(incomeSources).values({ label, amountCents: Math.abs(t.amountCents), cadence: 'monthly', dayOfMonth: day, isPrimary: 0, confirmed: 0, active: 1, detectedJson, merchantKey: key, lastSeen: t.bookingDate }).returning({ id: incomeSources.id }))[0].id;
  }
  const categoryId = t.categoryId ?? (await categoryIdByKey(db, CATEGORY_KEY.other));
  if (categoryId == null) return null;
  return (await db.insert(commitments).values({ label, amountCents: Math.abs(t.amountCents), cadence: 'monthly', dueDay: day, categoryId, confirmed: 0, active: 1, detectedJson, merchantKey: key, lastSeen: t.bookingDate }).returning({ id: commitments.id }))[0].id;
}

/** U2, the "part of fixed cost X" switch turned off: this row leaves the fixed cost and the sync does not link it again. */
export async function unlinkFromCommitment(db: Db, txId: number): Promise<void> {
  await db.update(transactions).set({ commitmentId: null, commitmentUnlinked: 1 }).where(eq(transactions.id, txId));
  await db.update(transactions).set({ categorySource: null }).where(and(eq(transactions.id, txId), eq(transactions.categorySource, 'commitment')));
}

// The confirmed fixed cost a debit belongs to by the linker's own rule: same merchant key, the nearest amount.
async function commitmentFor(db: Db, t: { merchantKey: string; amountCents: number }) {
  if (!t.merchantKey || t.amountCents >= 0) return null;
  const cs = await db.select({ id: commitments.id, label: commitments.label, amountCents: commitments.amountCents }).from(commitments)
    .where(and(eq(commitments.merchantKey, t.merchantKey), eq(commitments.confirmed, 1), eq(commitments.active, 1)));
  return cs.length ? cs.reduce((a, b) => (Math.abs(-t.amountCents - b.amountCents) < Math.abs(-t.amountCents - a.amountCents) ? b : a)) : null;
}

/** The fixed cost a row the owner unlinked would go back to (the switch on its detail), or null when it was not unlinked. */
export async function unlinkedCommitment(db: Db, txId: number): Promise<{ id: number; label: string } | null> {
  const [t] = await db.select({ merchantKey: transactions.merchantKey, amountCents: transactions.amountCents, unlinked: transactions.commitmentUnlinked, commitmentId: transactions.commitmentId }).from(transactions).where(eq(transactions.id, txId));
  if (!t || !t.unlinked || t.commitmentId != null) return null;
  return commitmentFor(db, t);
}

/** The switch turned back on: the row is the fixed cost's again (the match the linker would set), and syncs link it as before. */
export async function relinkToCommitment(db: Db, txId: number): Promise<void> {
  const [t] = await db.select({ merchantKey: transactions.merchantKey, amountCents: transactions.amountCents }).from(transactions).where(eq(transactions.id, txId));
  if (!t) return;
  const c = await commitmentFor(db, t);
  await db.update(transactions).set({ commitmentUnlinked: 0, ...(c && { commitmentId: c.id }) }).where(eq(transactions.id, txId));
}

// Phase 3: imported rows of a confirmed fixed cost or income point at it (commitment_id / income_source_id),
// matched on the detector's merchant key — debits to fixed costs, credits to incomes. That is what "paid"
// and "received" count. Rows the owner already linked are left alone. Returns the number of rows linked.
export async function linkRecurringTransactions(db: Db): Promise<number> {
  let n = 0;
  const fixed = await db.select({ id: commitments.id, key: commitments.merchantKey, amountCents: commitments.amountCents }).from(commitments).where(and(eq(commitments.confirmed, 1), eq(commitments.active, 1)));
  const incomes = await db.select({ id: incomeSources.id, key: incomeSources.merchantKey }).from(incomeSources).where(and(eq(incomeSources.confirmed, 1), eq(incomeSources.active, 1)));
  // Performance A: every sync runs this. One probe finds the merchants that still have rows to link (by the
  // merchant-key index); only those are written (it was an UPDATE per fixed cost and income, every sync).
  const keys = [...new Set([...fixed, ...incomes].map((x) => x.key).filter((k): k is string => !!k))];
  if (!keys.length) return 0;
  const waiting = new Set((await db.selectDistinct({ key: transactions.merchantKey }).from(transactions).where(and(inArray(transactions.merchantKey, keys),
    or(and(lt(transactions.amountCents, 0), isNull(transactions.commitmentId), eq(transactions.commitmentUnlinked, 0)), and(gt(transactions.amountCents, 0), isNull(transactions.incomeSourceId)))))).map((r) => r.key));
  if (!waiting.size) return 0;
  const byKey = new Map<string, typeof fixed>();
  for (const c of fixed) if (c.key && waiting.has(c.key)) byKey.set(c.key, [...(byKey.get(c.key) ?? []), c]);
  for (const [key, cs] of byKey) {
    const open = and(eq(transactions.merchantKey, key), lt(transactions.amountCents, 0), isNull(transactions.commitmentId), eq(transactions.commitmentUnlinked, 0));
    if (cs.length === 1) {
      n += (await db.update(transactions).set({ commitmentId: cs[0].id }).where(open).returning({ id: transactions.id })).length;
      continue;
    }
    // Several fixed costs at one merchant (two policies at one insurer): each debit goes to the nearest amount.
    for (const t of await db.select({ id: transactions.id, amountCents: transactions.amountCents }).from(transactions).where(open)) {
      const best = cs.reduce((a, b) => (Math.abs(-t.amountCents - b.amountCents) < Math.abs(-t.amountCents - a.amountCents) ? b : a));
      await db.update(transactions).set({ commitmentId: best.id }).where(eq(transactions.id, t.id));
      n++;
    }
  }
  for (const s of incomes) {
    if (!s.key || !waiting.has(s.key)) continue;
    const rows = await db.update(transactions).set({ incomeSourceId: s.id }).where(and(eq(transactions.merchantKey, s.key), gt(transactions.amountCents, 0), isNull(transactions.incomeSourceId))).returning({ id: transactions.id });
    n += rows.length;
  }
  return n;
}
