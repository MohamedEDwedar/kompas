import { and, desc, eq, lt } from 'drizzle-orm';
import type { Db } from '../db';
import { cycles } from '../schema';
import type { Cycle } from '@/engine/cycle';
import type { CycleSummary } from '@/engine/cycleClose';

// One `cycles` row per cycle start (unique index); closed rows keep their summary. `expectedIncomeCents` is worked out
// only when the row is new (Performance A: the rollover ran the cycle's engine inputs on every sync for it).
export async function ensureCurrentCycle(db: Db, cycle: Cycle, expectedIncomeCents: number | (() => Promise<number>)): Promise<{ id: number }> {
  const [row] = await db.select({ id: cycles.id }).from(cycles).where(eq(cycles.startDate, cycle.start));
  if (row) return row;
  const expected = typeof expectedIncomeCents === 'number' ? expectedIncomeCents : await expectedIncomeCents();
  const [ins] = await db.insert(cycles).values({ startDate: cycle.start, endDate: cycle.end, expectedIncomeCents: expected, closed: 0 }).returning({ id: cycles.id });
  return ins;
}

export async function openCyclesEndingBefore(db: Db, dateIso: string): Promise<{ id: number; start: string; end: string }[]> {
  const rows = await db.select({ id: cycles.id, start: cycles.startDate, end: cycles.endDate }).from(cycles).where(and(eq(cycles.closed, 0), lt(cycles.endDate, dateIso)));
  return rows;
}

export async function closeCycleRow(db: Db, id: number, summary: CycleSummary, actualIncomeCents: number): Promise<void> {
  await db.update(cycles).set({ closed: 1, summaryJson: JSON.stringify(summary), actualIncomeCents, endDate: summary.end }).where(eq(cycles.id, id));
}

// Newest first.
export async function listClosedCycles(db: Db, limit: number): Promise<{ id: number; start: string; end: string; summary: CycleSummary | null }[]> {
  const rows = await db.select().from(cycles).where(eq(cycles.closed, 1)).orderBy(desc(cycles.startDate)).limit(limit);
  return rows.map((r) => {
    let summary: CycleSummary | null = null;
    try {
      summary = r.summaryJson ? (JSON.parse(r.summaryJson) as CycleSummary) : null;
    } catch {
      summary = null;
    }
    return { id: r.id, start: r.startDate, end: r.endDate, summary };
  });
}
