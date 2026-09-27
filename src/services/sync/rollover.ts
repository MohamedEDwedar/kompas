import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cycles } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { linkRecurringTransactions } from '@/data/repos/planWrite';
import { categoryActuals, listSalaryDates, loadCycleInputs, savingsMoved } from '@/data/repos/engineInputs';
import { closeCycleRow, ensureCurrentCycle, openCyclesEndingBefore } from '@/data/repos/cycles';
import { cycleContaining, cycleFor } from '@/engine/cycle';
import { cycleQuantities } from '@/engine/budget';
import { closeCycle } from '@/engine/cycleClose';
import { toIso } from '@/lib/dateMath';
import { seedReferenceBudgets, type HouseholdType } from '@/data/seed/nibud';

// The open cycles that ended before today (pure).
export function planRollover(open: { id: number; end: string }[], today: string): number[] {
  return open.filter((c) => c.end < today).map((c) => c.id);
}

// The first piece of the sync orchestrator (Phase 5 moves it into step 1): close every past cycle with its
// summary, then make sure the current cycle has its row. Idempotent.
export async function rolloverCyclesIfNeeded(db: Db, now: Date): Promise<{ closed: number; currentCycleId: number }> {
  await linkRecurringTransactions(db);
  // F17: the Nibud references for the owner's household type (cheap and idempotent, so a change applies on next open).
  await seedReferenceBudgets(db, ((await getSetting<string>(db, 'householdType')) ?? 'single') as HouseholdType);
  const payday = await getSetting<number>(db, 'payday');
  const salaryDates = await listSalaryDates(db);
  const today = toIso(now);
  let closed = 0;
  for (const id of planRollover(await openCyclesEndingBefore(db, today), today)) {
    const [row] = await db.select().from(cycles).where(eq(cycles.id, id));
    const cycle = cycleContaining(payday, row.startDate, salaryDates);
    const q = cycleQuantities(await loadCycleInputs(db, cycle));
    const summary = closeCycle(q, cycle, await categoryActuals(db, cycle), await savingsMoved(db, cycle));
    await closeCycleRow(db, id, summary, q.incomeReceivedCents);
    closed++;
  }
  const current = cycleFor(payday, now, salaryDates);
  const { id } = await ensureCurrentCycle(db, current, cycleQuantities(await loadCycleInputs(db, current)).incomeExpectedCents);
  return { closed, currentCycleId: id };
}
