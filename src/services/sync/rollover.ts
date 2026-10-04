import { eq, inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { budgets, categories, cycles, healthScores } from '@/data/schema';
import { getSettings } from '@/data/repos/today';
import { categoryActualsMany, loadCycleInputsMany, savingsMovedMany } from '@/data/repos/cycleBatch';
import { linkRecurringTransactions } from '@/data/repos/planWrite';
import { listSalaryDates, loadCycleInputs } from '@/data/repos/engineInputs';
import { closeCycleRow, ensureCurrentCycle, listClosedCycles } from '@/data/repos/cycles';
import { median6, type CycleCategoryTotals } from '@/engine/analytics';
import { cycleContaining, cycleFor } from '@/engine/cycle';
import { cycleQuantities } from '@/engine/budget';
import { closeCycle, type CycleSummary } from '@/engine/cycleClose';
import { healthFor } from '@/engine/health';
import { median } from '@/engine/itemAnalytics';
import { DISCRETIONARY } from '@/engine/plan';
import { listGoals } from '@/data/repos/goals';
import { writeHealth } from '@/data/repos/health';
import { amsterdamDay } from '@/lib/dateMath';
import { seedReferenceBudgets, type HouseholdType } from '@/data/seed/nibud';

// The open cycles that ended before today (pure).
export function planRollover(open: { id: number; end: string }[], today: string): number[] {
  return open.filter((c) => c.end < today).map((c) => c.id);
}

// The first piece of the sync orchestrator (Phase 5 moves it into step 1): close every past cycle with its
// summary, then make sure the current cycle has its row. Idempotent.
// Performance A: the periods to close are read together (cycleBatch.ts: a handful of statements for any number of
// them — the first sync after a five-year import closes ~60) and the health rows go in with one insert.
export async function rolloverCyclesIfNeeded(db: Db, now: Date): Promise<{ closed: number; currentCycleId: number; linked: number }> {
  const linked = await linkRecurringTransactions(db);
  const settings = await getSettings(db, ['householdType', 'payday']);
  // F17: the Nibud references for the owner's household type (cheap and idempotent, so a change applies on next open).
  await seedReferenceBudgets(db, ((settings.get('householdType') as string | undefined) ?? 'single') as HouseholdType);
  const payday = (settings.get('payday') as number | undefined) ?? null;
  const salaryDates = await listSalaryDates(db);
  const today = amsterdamDay(now);
  // An open row made before there was a payday (a calendar month), or before the payday changed, no longer
  // starts a cycle: drop it rather than summarise the same days twice.
  const open = await db.select({ id: cycles.id, start: cycles.startDate, end: cycles.endDate }).from(cycles).where(eq(cycles.closed, 0));
  const kept = [];
  for (const row of open) {
    if (payday != null && cycleContaining(payday, row.start, salaryDates).start !== row.start) await db.delete(cycles).where(eq(cycles.id, row.id));
    else kept.push(row);
  }
  const ids = planRollover(kept, today);
  if (ids.length) {
    const byId = new Map(kept.map((r) => [r.id, r]));
    const toClose = ids.map((id) => ({ id, cycle: cycleContaining(payday, byId.get(id)!.start, salaryDates) }));
    const periods = toClose.map((c) => c.cycle);
    const [inputs, actuals, moved, goals, history, known] = await Promise.all([
      loadCycleInputsMany(db, periods),
      categoryActualsMany(db, periods),
      savingsMovedMany(db, periods),
      listGoals(db),
      listClosedCycles(db, 6),
      db.select({ cycleId: healthScores.cycleId }).from(healthScores).where(inArray(healthScores.cycleId, ids)),
    ]);
    // §11.8: each period's health reads the six newest closed periods — those closed before this run, and the ones
    // this run has closed so far (in the order it closes them, as before).
    const closedSoFar = history.map((c) => ({ start: c.start, summary: c.summary }));
    const withHealth = new Set(known.map((k) => k.cycleId));
    const fresh: (typeof healthScores.$inferInsert)[] = [];
    const at = now.toISOString();
    for (const [n, { id, cycle }] of toClose.entries()) {
      const q = cycleQuantities(inputs[n]);
      const summary = closeCycle(q, cycle, actuals[n], moved[n]);
      await closeCycleRow(db, id, summary, q.incomeReceivedCents);
      closedSoFar.push({ start: cycle.start, summary });
      closedSoFar.sort((x, y) => (x.start < y.start ? 1 : x.start > y.start ? -1 : 0));
      const health = healthOf(goals, closedSoFar.slice(0, 6), summary);
      if (withHealth.has(id)) await writeHealth(db, id, health, at);
      else fresh.push({ cycleId: id, ...health, computedAt: at });
    }
    if (fresh.length) await db.insert(healthScores).values(fresh);
    await writeBudgetMedians(db);
  }
  const current = cycleFor(payday, now, salaryDates);
  const { id } = await ensureCurrentCycle(db, current, async () => cycleQuantities(await loadCycleInputs(db, current)).incomeExpectedCents);
  return { closed: ids.length, currentCycleId: id, linked };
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
// (all goals without one), and the median variable spend of the last six closed cycles (`lastSix`, newest first).
function healthOf(goals: Awaited<ReturnType<typeof listGoals>>, lastSix: { summary: CycleSummary | null }[], summary: CycleSummary) {
  const buffer = goals.find((g) => g.isBuffer);
  const variable = lastSix.flatMap((c) => (c.summary ? [c.summary.variable.spentCents] : []));
  return healthFor({
    incomeReceivedCents: summary.income.receivedCents,
    savingsTransfersCents: summary.savings.movedCents,
    savingsBalanceCents: buffer ? buffer.savedCents : goals.reduce((a, g) => a + g.savedCents, 0),
    fixedDueCents: summary.fixed.dueCents,
    medianVariableCents: median(variable),
    discretionaryCents: summary.variable.byCategory.filter((c) => DISCRETIONARY.has(c.key)).reduce((a, c) => a + c.spentCents, 0),
  });
}
