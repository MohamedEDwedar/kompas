import { and, desc, eq, gte, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm';
import { pendingPurchaseCents } from './purchases';
import type { Db } from '../db';
import { accounts, cashLog, categories, commitments, incomeSources, transactions, wishlist } from '../schema';
import type { Cycle } from '@/engine/cycle';
import { cycleQuantities, dueDate, type CycleInputs } from '@/engine/budget';
import type { PlanInputs } from '@/engine/plan';
import { receiptKindTotals } from './leaks';
import type { CategoryActual } from '@/engine/cycleClose';
import { planTotals } from './plan';
import { listBudgetsWithSpend } from './budgets';
import { getClock } from '@/lib/clock';

// Phase 3: the engine's inputs for one cycle, read with grouped queries over that cycle's rows only
// (phone spec §19), never every transaction into JS.

// Booking dates of the main income's credits in the last 14 months, newest first: the early-salary snap.
export async function listSalaryDates(db: Db): Promise<string[]> {
  const [primary] = await db.select({ id: incomeSources.id }).from(incomeSources).where(and(eq(incomeSources.isPrimary, 1), eq(incomeSources.active, 1)));
  if (!primary) return [];
  const since = getClock()();
  since.setMonth(since.getMonth() - 14);
  const rows = await db
    .select({ d: transactions.bookingDate })
    .from(transactions)
    .where(and(eq(transactions.incomeSourceId, primary.id), gte(transactions.bookingDate, since.toISOString().slice(0, 10))))
    .orderBy(desc(transactions.bookingDate));
  return rows.map((r) => r.d);
}

const inCycle = (c: Cycle) => and(gte(transactions.bookingDate, c.start), lte(transactions.bookingDate, c.end));

export async function loadCycleInputs(db: Db, cycle: Cycle): Promise<CycleInputs> {
  const incomes = await db.select().from(incomeSources).where(and(eq(incomeSources.confirmed, 1), eq(incomeSources.active, 1)));
  const fixed = await db
    .select({ c: commitments, key: categories.key })
    .from(commitments)
    .innerJoin(categories, eq(commitments.categoryId, categories.id))
    .where(and(eq(commitments.confirmed, 1), eq(commitments.active, 1)));
  const paid = await db.selectDistinct({ id: transactions.commitmentId }).from(transactions).where(and(inCycle(cycle), isNotNull(transactions.commitmentId), lt(transactions.amountCents, 0)));
  const [received] = await db.select({ v: sql<number>`coalesce(sum(${transactions.amountCents}), 0)`.mapWith(Number) }).from(transactions).where(and(inCycle(cycle), isNotNull(transactions.incomeSourceId)));
  // Variable spend: debits in variable categories that are not a fixed cost; a refund there lowers it.
  const [variable] = await db
    .select({ v: sql<number>`coalesce(-sum(${transactions.amountCents}), 0)`.mapWith(Number) })
    .from(transactions)
    .innerJoin(categories, eq(transactions.categoryId, categories.id))
    .where(and(inCycle(cycle), eq(categories.kind, 'variable'), isNull(transactions.commitmentId)));
  const [cash] = await db.select({ v: sql<number>`coalesce(sum(${cashLog.amountCents}), 0)`.mapWith(Number) }).from(cashLog).where(and(gte(cashLog.spentAt, cycle.start), lte(cashLog.spentAt, `${cycle.end}T23:59:59`)));
  // §15.14: once the cycle has cash logs, the ATM withdrawals (category contant) that paid for them leave variable
  // spend — the logs say where the cash went; without logs the withdrawal is the only trace and stays.
  const [atm] = cash?.v ? await db.select({ v: sql<number>`coalesce(-sum(${transactions.amountCents}), 0)`.mapWith(Number) }).from(transactions)
    .innerJoin(categories, eq(transactions.categoryId, categories.id))
    .where(and(inCycle(cycle), eq(categories.key, 'contant'), isNull(transactions.commitmentId))) : [];
  // Phase 6b (§15.5): a wish marked "Gekocht" this cycle whose debit has not arrived yet is spent already.
  const [boughtWishes] = await db.select({ v: sql<number>`coalesce(sum(${wishlist.amountCents}), 0)`.mapWith(Number) }).from(wishlist)
    .where(and(eq(wishlist.status, 'bought'), isNull(wishlist.transactionId), gte(wishlist.decidedAt, cycle.start), lte(wishlist.decidedAt, `${cycle.end}T23:59:59`)));
  const [balance] = await db.select({ v: sql<number | null>`sum(${accounts.balanceCents})` }).from(accounts).where(and(eq(accounts.inBudget, 1), isNotNull(accounts.balanceCents)));
  const plan = await planTotals(db);
  return {
    cycle,
    incomes: incomes.map((s) => ({ id: s.id, amountCents: s.amountCents, cadence: s.cadence, dayOfMonth: s.dayOfMonth, month: s.month, isPrimary: !!s.isPrimary })),
    commitments: fixed.map(({ c, key }) => ({ id: c.id, label: c.label, amountCents: c.amountCents, cadence: c.cadence, dueDay: c.dueDay, dueMonth: c.dueMonth, categoryKey: key })),
    paidCommitmentIds: paid.map((r) => r.id!),
    receivedIncomeCents: received?.v ?? 0,
    provisionsMonthlyCents: plan.provisionsMonthlyCents,
    savingsTargetCents: plan.savingsMonthlyCents,
    variableSpentCents: Math.max(0, (variable?.v ?? 0) - (atm?.v ?? 0)),
    cashCents: cash?.v ?? 0,
    // A wish marked bought (6b) and a purchase an e-mail announced (6c), until their bank debits arrive.
    pendingPurchasesCents: (boughtWishes?.v ?? 0) + (await pendingPurchaseCents(db, cycle.start, cycle.end)),
    liabilitiesCents: plan.liabilitiesOutstandingCents,
    balanceNowCents: balance?.v == null ? null : Number(balance.v),
  };
}

// Planned against spent per budgeted category, for the cycle's summary.
export async function categoryActuals(db: Db, cycle: Cycle): Promise<CategoryActual[]> {
  return (await listBudgetsWithSpend(db, cycle.start, cycle.end)).map((b) => ({ categoryKey: b.key, label: b.label, limitCents: b.limitCents, spentCents: b.spentCents }));
}

// Money moved to the owner's own savings accounts in the cycle (debits whose counterparty is one of them).
export async function savingsMoved(db: Db, cycle: Cycle): Promise<number> {
  const savings = (await db.select({ iban: accounts.iban }).from(accounts).where(eq(accounts.role, 'savings'))).map((a) => a.iban).filter((i): i is string => !!i);
  if (!savings.length) return 0;
  const rows = await db.select({ amountCents: transactions.amountCents, iban: transactions.counterpartyIban }).from(transactions).where(and(inCycle(cycle), lt(transactions.amountCents, 0)));
  return rows.filter((r) => r.iban && savings.includes(r.iban)).reduce((a, r) => a - r.amountCents, 0);
}

/**
 * Phase 8 (§11.7/§11.9): the plan generator's inputs for a cycle — the §11.2 totals, the fixed costs due in it,
 * and per budget its limit, six-cycle median and Nibud reference. Groceries carry the snack share (snacks, drinks,
 * alcohol, ready meals) from the previous, complete cycle's receipts.
 */
export async function loadPlanInputs(db: Db, cycle: Cycle, previous: Cycle): Promise<PlanInputs> {
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  const budgets = await listBudgetsWithSpend(db, cycle.start, cycle.end);
  const snackShareCents = (await receiptKindTotals(db, previous)).reduce((a, k) => a + k.totalCents, 0);
  return {
    incomeCents: q.incomeExpectedCents, fixedDueCents: q.fixedDueCents, provisionsCents: q.provisionsMonthlyCents, savingsTargetCents: q.savingsTargetCents, days: cycle.days,
    commitments: inputs.commitments.filter((c) => dueDate(c, cycle) != null).map((c) => ({ id: c.id, label: c.label, amountCents: c.amountCents })),
    categories: budgets.map((b) => ({ key: b.key, limitCents: b.limitCents, medianCents: b.medianCents, referenceCents: b.referenceCents, ...(b.key === 'boodschappen' && snackShareCents > 0 && { snackShareCents }) })),
  };
}
