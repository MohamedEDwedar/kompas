import { asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { cycles, healthScores } from '../schema';
import type { HealthRow } from '@/engine/health';

/** A stored row: the buffer is null for a period backfilled from history (no savings balance back then). */
export type StoredHealth = Omit<HealthRow, 'bufferMonthsX100'> & { bufferMonthsX100: number | null };

// Phase 8 (§11.8): one health row per closed cycle, written at close.
export async function writeHealth(db: Db, cycleId: number, row: StoredHealth, computedAt: string): Promise<void> {
  const [known] = await db.select({ id: healthScores.id }).from(healthScores).where(eq(healthScores.cycleId, cycleId));
  if (known) await db.update(healthScores).set({ ...row, computedAt }).where(eq(healthScores.id, known.id));
  else await db.insert(healthScores).values({ cycleId, ...row, computedAt });
}

/** The last `n` cycles' rows, oldest first. */
export async function listHealth(db: Db, n: number): Promise<(StoredHealth & { cycleStart: string })[]> {
  const rows = await db
    .select({ cycleStart: cycles.startDate, savingsRateBps: healthScores.savingsRateBps, bufferMonthsX100: healthScores.bufferMonthsX100, fixedRatioBps: healthScores.fixedRatioBps, discretionaryRatioBps: healthScores.discretionaryRatioBps })
    .from(healthScores)
    .innerJoin(cycles, eq(cycles.id, healthScores.cycleId))
    .orderBy(desc(cycles.startDate), asc(healthScores.id))
    .limit(n);
  return rows.reverse();
}
