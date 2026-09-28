import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { budgets, categories, cycles } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { linkRecurringTransactions } from '@/data/repos/planWrite';
import { categoryActuals, listSalaryDates, loadCycleInputs, savingsMoved } from '@/data/repos/engineInputs';
import { closeCycleRow, ensureCurrentCycle, listClosedCycles, openCyclesEndingBefore } from '@/data/repos/cycles';
import { median6, type CycleCategoryTotals } from '@/engine/analytics';
import { cycleContaining, cycleFor } from '@/engine/cycle';
import { cycleQuantities } from '@/engine/budget';
import { closeCycle, type CycleSummary } from '@/engine/cycleClose';
import { healthFor } from '@/engine/health';
import { median } from '@/engine/itemAnalytics';
import { DISCRETIONARY } from '@/engine/plan';
import { listGoals } from '@/data/repos/goals';
import { writeHealth } from '@/data/repos/health';
import { toIso } from '@/lib/dateMath';
import { seedReferenceBudgets, type HouseholdType } from '@/data/seed/nibud';

// The open cycles that ended before today (pure).
export function planRollover(open: { id: number; end: string }[], today: string): number[] {
  return open.filter((c) => c.end < today).map((c) => c.id);
}

// The first piece of the sync orchestrator (Phase 5 moves it into step 1): close every past cycle with its
// summary, then make sure the current cycle has its row. Idempotent.
export async function rolloverCyclesIfNeeded(db: Db, now: Date): Promise<{ closed: number; currentCycleId: number; linked: number }> {
  const linked = await linkRecurringTransactions(db);
  // F17: the Nibud references for the owner's household type (cheap and idempotent, so a change applies on next open).
  await seedReferenceBudgets(db, ((await getSetting<string>(db, 'householdType')) ?? 'single') as HouseholdType);
  const payday = await getSetting<number>(db, 'payday');
  const salaryDates = await listSalaryDates(db);
  const today = toIso(now);
  // An open row made before there was a payday (a calendar month), or before the payday changed, no longer
  // starts a cycle: drop it rather than summarise the same days twice.
  if (payday != null) {
    for (const row of await db.select({ id: cycles.id, start: cycles.startDate }).from(cycles).where(eq(cycles.closed, 0))) {
      if (cycleContaining(payday, row.start, salaryDates).start !== row.start) await db.delete(cycles).where(eq(cycles.id, row.id));
    }
  }
  let closed = 0;
  for (const id of planRollover(await openCyclesEndingBefore(db, today), today)) {
    const [row] = await db.select().from(cycles).where(eq(cycles.id, id));
    const cycle = cycleContaining(payday, row.startDate, salaryDates);
    const q = cycleQuantities(await loadCycleInputs(db, cycle));
    const summary = closeCycle(q, cycle, await categoryActuals(db, cycle), await savingsMoved(db, cycle));
    await closeCycleRow(db, id, summary, q.incomeReceivedCents);
    await writeHealth(db, id, await healthOf(db, summary), now.toISOString());
    closed++;
  }
  if (closed) await writeBudgetMedians(db);
  const current = cycleFor(payday, now, salaryDates);
  const { id } = await ensureCurrentCycle(db, current, cycleQuantities(await loadCycleInputs(db, current)).incomeExpectedCents);
  return { closed, currentCycleId: id, linked };
}

// "Jouw mediaan" (Plan → Budgetten, Insights): each budget's median over its last six closed cycles, taken
// from the stored summaries, written once per close.
async function writeBudgetMedians(db: Db): Promise<void> {
  const history: CycleCategoryTotals[] = (await listClosedCycles(db, 6))
    .reverse()
    .filter((c) => c.summary)
    .map((c) => ({ start: c.start, end: c.end, byKey: Object.fromEntries(c.summary!.variable.byCategory.map((b) => [b.key, b.spentCents])) }));
  const rows = await db.select({ id: budgets.id, key: categories.key }).from(budgets).innerJoin(categories, eq(budgets.categoryId, categories.id));
  for (const r of rows) await db.update(budgets).set({ medianCents: median6(history, r.key) }).where(eq(budgets.id, r.id));
}

// §11.8 for a cycle just closed: savings moved and discretionary spend from its summary, the Buffer's balance
// (all goals without one), and the median variable spend of the last six closed cycles.
async function healthOf(db: Db, summary: CycleSummary) {
  const goals = await listGoals(db);
  const buffer = goals.find((g) => g.isBuffer);
  const variable = (await listClosedCycles(db, 6)).flatMap((c) => (c.summary ? [c.summary.variable.spentCents] : []));
  return healthFor({
    incomeReceivedCents: summary.income.receivedCents,
    savingsTransfersCents: summary.savings.movedCents,
    savingsBalanceCents: buffer ? buffer.savedCents : goals.reduce((a, g) => a + g.savedCents, 0),
    fixedDueCents: summary.fixed.dueCents,
    medianVariableCents: median(variable),
    discretionaryCents: summary.variable.byCategory.filter((c) => DISCRETIONARY.has(c.key)).reduce((a, c) => a + c.spentCents, 0),
  });
}
