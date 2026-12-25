import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamWindow, monthsAgo } from '@/lib/dateMath';
import { and, desc, eq, gte, lt, lte, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { incomeSources, transactions } from '../schema';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { getSetting } from './settings';
import { cycleQuantities, reserveOf, type CommitmentRow, type CycleInputs } from '@/engine/budget';
import { certainOf, ESTIMATE_KEY, estimateOf } from '@/engine/fixedContract';
import type { PlanInputs } from '@/engine/plan';
import { savingsIn } from './goals';
import { receiptKindTotals } from './leaks';
import { loadInstalmentFacts } from './liabilities';
import { instalmentsDue } from '@/engine/outstanding';
import type { CategoryActual } from '@/engine/cycleClose';
import { listBudgetsWithSpend } from './budgets';
import { getClock } from '@/lib/clock';
import { applyShares, parseSplitData, settledToPayer, SPLIT_JSON } from '@/sharing/yourShare';

// Phase 3: the engine's inputs for one cycle, read with grouped queries over that cycle's rows only
// (phone spec §19), never every transaction into JS.

// Booking dates of the main income's credits in the last 14 months, newest first: the early-salary snap.
export async function listSalaryDates(db: Db): Promise<string[]> {
  // One statement: the first active primary source is a subquery, not a round trip (Q2 added this read to every screen).
  const since = monthsAgo(getClock()(), 14);
  const rows = await db
    .select({ d: transactions.bookingDate })
    .from(transactions)
    .where(and(eq(transactions.incomeSourceId, sql`(select id from income_sources where is_primary = 1 and active = 1 limit 1)`), gte(transactions.bookingDate, since)))
    .orderBy(desc(transactions.bookingDate));
  return rows.map((r) => r.d);
}

/**
 * The one current cycle every screen uses: the payday plus the salary's real credit dates (the early-salary snap), as
 * Today shows it. A missing payday is the calendar month (the engine's own fallback). The demo has no real salary.
 */
export async function currentCycle(db: Db, now: Date, o: { payday?: number | null; demo?: boolean } = {}): Promise<{ cycle: Cycle; payday: number | null; salaryDates: string[] }> {
  const payday = o.payday !== undefined ? o.payday : (await getSetting<number>(db, 'payday')) ?? null;
  const salaryDates = o.demo || payday == null ? [] : await listSalaryDates(db);
  return { cycle: cycleFor(payday, now, salaryDates), payday, salaryDates };
}

/**
 * The rows (`transactions t`, category `k`) whose sum is the variable spend, for loadCycleInputs and loadCycleInputsMany: of the variable categories, and
 * of Refund, whose stored kind is `income` but which is money a shop gives back (P-11: it lowers the spend of the period it arrives in, as it
 * lowers Money's Out). Not a fixed cost, and not an order paid later, whose instalments count instead.
 */
export const VARIABLE_SPEND = sql`(k.kind = 'variable' or k.key = ${CATEGORY_KEY.refund}) and (k.kind = 'variable' or t.income_source_id is null) and t.commitment_id is null
      and t.id not in (select transaction_id from liability_purchases where transaction_id is not null)`;

/** Of such rows of the days from `start` to `end`: what the saving plan of the thing they paid for had put aside in the periods before (Clarity C7, P-5). It came off Left to spend then. */
export const savedForSpend = (start: SQL, end: SQL): SQL => sql`(select coalesce(sum(w.saved_cents), 0) from wishlist w cross join transactions t on t.id = w.transaction_id join categories k on k.id = t.category_id
      where w.status = 'bought' and w.saved_cents > 0 and t.booking_date >= ${start} and t.booking_date <= ${end} and ${VARIABLE_SPEND})`;
/** The things marked bought whose debit is not in, decided between two instants: each less what its saving plan had put aside. */
export const pendingWishes = (from: SQL, to: SQL): SQL => sql`(select coalesce(sum(max(0, amount_cents - coalesce(saved_cents, 0))), 0) from wishlist where status = 'bought' and transaction_id is null and decided_at >= ${from} and decided_at < ${to})`;

/** The columns of `FixedCostRow`, in its order, from `commitments c` joined to its category `k`: loadCycleInputs and loadCycleInputsMany read the same. */
export const FIXED_COST_COLUMNS = sql`c.id, c.label, c.amount_cents, c.cadence, c.due_day, c.due_month, k.key, c.start_date, c.end_date, c.notice_days, c.reserve_cents, c.detected_json, c.merchant_key, c.reserve_since`;
export type FixedCostRow = [id: number, label: string, amountCents: number, cadence: CommitmentRow['cadence'], dueDay: number | null, dueMonth: number | null, categoryKey: string,
  startDate: string | null, endDate: string | null, noticeDays: number | null, reserveCents: number | null, detectedJson: string | null, merchantKey: string | null, reserveSince: string | null];
/** One such row as the engine's fixed cost. */
export function commitmentOf(row: readonly [...FixedCostRow, ...unknown[]]): CommitmentRow {
  const [id, label, amountCents, cadence, dueDay, dueMonth, categoryKey, startDate, endDate, noticeDays, reserveCents, detected, merchantKey, reserveSince] = row;
  const estimate = estimateOf({ merchantKey, detectedJson: detected, cadence, reserveCents }); // likely, whatever the owner corrected
  return { id, label, amountCents, cadence, dueDay, dueMonth, categoryKey, startDate, endDate, noticeDays, reserveCents, reserveSince, certain: !estimate && certainOf(detected, { startDate, endDate }), estimate, matchable: merchantKey != null && !ESTIMATE_KEY.test(merchantKey) };
}

const inCycle = (c: Cycle) => and(gte(transactions.bookingDate, c.start), lte(transactions.bookingDate, c.end));

/**
 * Performance A: four statements (it was fifteen): the confirmed incomes, the confirmed fixed costs with whether a
 * debit paid each in the cycle, every sum the engine needs in one row of scalar subqueries, and the instalment facts.
 * Each subquery reads one index range (commitment/day, category/day, day) of the cycle, never the whole table.
 */
export async function loadCycleInputs(db: Db, cycle: Cycle): Promise<CycleInputs> {
  const incomes = await db.select().from(incomeSources).where(and(eq(incomeSources.confirmed, 1), eq(incomeSources.active, 1)));
  const s = cycle.start, e = cycle.end, w = amsterdamWindow(cycle.start, cycle.end);
  const fixed = await db.values<[...FixedCostRow, paid: number]>(sql`
    select ${FIXED_COST_COLUMNS},
      exists(select 1 from transactions t where t.commitment_id = c.id and t.booking_date >= ${s} and t.booking_date <= ${e} and t.amount_cents < 0)
    from commitments c join categories k on k.id = c.category_id
    where c.confirmed = 1 and c.active = 1`);
  const [v] = await db.values<(number | null)[]>(sql`select
    (select coalesce(sum(amount_cents), 0) from transactions where booking_date >= ${s} and booking_date <= ${e} and income_source_id is not null),
    (select coalesce(-sum(t.amount_cents), 0) from transactions t join categories k on k.id = t.category_id where t.booking_date >= ${s} and t.booking_date <= ${e} and ${VARIABLE_SPEND}) - ${savedForSpend(sql`${s}`, sql`${e}`)},
    (select coalesce(sum(amount_cents), 0) from cash_log where spent_at >= ${w.from} and spent_at < ${w.to}),
    (select coalesce(-sum(t.amount_cents), 0) from transactions t join categories k on k.id = t.category_id where t.booking_date >= ${s} and t.booking_date <= ${e} and k.key = ${CATEGORY_KEY.cash} and t.commitment_id is null),
    ${pendingWishes(sql`${w.from}`, sql`${w.to}`)},
    (select sum(balance_cents) from accounts where in_budget = 1 and balance_cents is not null),
    (select coalesce(sum(monthly_set_aside_cents), 0) from provisions where active = 1),
    ${savingsIn(sql`${s}`, sql`${e}`)},
    (select coalesce(sum(current_balance_cents), 0) from liabilities where active = 1),
    ${SPLIT_JSON}`);
  const [received, variable, cash, atm, boughtWishes, balance, provisionsMonthly, savingsMonthly, liabilitiesOutstanding] = (v as unknown as (number | null)[]).slice(0, 9).map((x) => (x == null ? null : Number(x)));
  let commitments: CycleInputs['commitments'] = fixed.map(commitmentOf);
  let paidCommitmentIds = fixed.filter((r) => !!r[14]).map((r) => r[0]);
  // Ruling 12: the splits ride on the row above, so no split or one run the same statements. A share replaces the amount (ruling 9) and settles can pay a synthetic line (ruling 10).
  const sp = parseSplitData((v as unknown as unknown[])[9]);
  if (sp) {
    const a = applyShares(commitments, sp.lines, sp.members, sp.me, cycle, settledToPayer(sp.settles, sp.me, cycle));
    commitments = a.commitments;
    paidCommitmentIds = [...paidCommitmentIds, ...a.paidSyntheticIds];
  }
  return {
    cycle,
    incomes: incomes.map((r) => ({ id: r.id, amountCents: r.amountCents, cadence: r.cadence, anchorDate: r.anchorDate, dayOfMonth: r.dayOfMonth, month: r.month, isPrimary: !!r.isPrimary })),
    commitments,
    paidCommitmentIds,
    receivedIncomeCents: received ?? 0,
    provisionsMonthlyCents: provisionsMonthly ?? 0,
    savingsTargetCents: savingsMonthly ?? 0,
    // Variable spend: debits in variable categories that are not a fixed cost; a refund there, or one filed under Refund, lowers it. §15.14: once
    // the cycle has cash logs, the ATM withdrawals (category contant) that paid for them leave variable spend — the
    // logs say where the cash went; without logs the withdrawal is the only trace and stays.
    variableSpentCents: Math.max(0, (variable ?? 0) - (cash ? atm ?? 0 : 0)),
    cashCents: cash ?? 0,
    // A wish marked bought (6b), until its bank debit arrives; without what its saving plan had put aside.
    pendingWishesCents: boughtWishes ?? 0,
    // Pay-later instalments falling due in the cycle count like fixed costs; the purchase's own spend row no longer counts in variable spend (above).
    instalments: instalmentsDue(await loadInstalmentFacts(db), cycle).map(({ label, date, amountCents }) => ({ label, date, amountCents })),
    liabilitiesCents: liabilitiesOutstanding ?? 0,
    balanceNowCents: balance,
  };
}

// Planned against spent per budgeted category, for the cycle's summary.
export async function categoryActuals(db: Db, cycle: Cycle): Promise<CategoryActual[]> {
  return (await listBudgetsWithSpend(db, cycle.start, cycle.end)).map((b) => ({ categoryKey: b.key, label: b.label, limitCents: b.limitCents, spentCents: b.spentCents }));
}

// Money moved to the owner's own savings accounts in the cycle (debits whose counterparty is one of them).
export async function savingsMoved(db: Db, cycle: Cycle): Promise<number> {
  // Performance A: one statement over the cycle's debits (it read them all into JS).
  const [r] = await db.values<[number]>(sql`select coalesce(-sum(amount_cents), 0) from transactions
    where booking_date >= ${cycle.start} and booking_date <= ${cycle.end} and amount_cents < 0
      and counterparty_iban in (select iban from accounts where role = 'savings' and iban is not null)`);
  return Number(r?.[0] ?? 0);
}

/**
 * Phase 8 (§11.7/§11.9): the plan generator's inputs for a cycle — the fixed terms of Left to spend, the fixed costs
 * behind them (each at what it takes off this cycle: in full, or the reserve of a quarterly or yearly one and what its bill still needs beside it), and per budget
 * its limit, six-cycle median and Nibud reference. The instalments stay out: a budget's limit and median hold a pay-later
 * order in full on the day it was bought, so its instalments would count it twice. Groceries carry the snack share
 * (snacks, drinks, alcohol, ready meals) from the previous, complete cycle's receipts.
 */
export async function loadPlanInputs(db: Db, cycle: Cycle, previous: Cycle): Promise<PlanInputs> {
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  const budgets = await listBudgetsWithSpend(db, cycle.start, cycle.end);
  const snackShareCents = (await receiptKindTotals(db, previous)).reduce((a, k) => a + k.totalCents, 0);
  return {
    incomeCents: q.incomeExpectedCents, fixedDueCents: q.fixedForLeftCents, provisionsCents: q.setAsideCents, savingsTargetCents: q.savingsTargetCents, days: cycle.days,
    commitments: [...q.fixedForLeft, ...inputs.commitments.map((c) => ({ id: c.id, label: c.label, amountCents: reserveOf(c, cycle) })).filter((c) => c.amountCents > 0)],
    categories: budgets.map((b) => ({ key: b.key, limitCents: b.limitCents, medianCents: b.medianCents, referenceCents: b.referenceCents, ...(b.key === CATEGORY_KEY.groceries && snackShareCents > 0 && { snackShareCents }) })),
  };
}
