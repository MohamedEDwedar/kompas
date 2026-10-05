import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cycles, healthScores, transactions } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { categoryActualsMany, loadCycleInputsMany, savingsMovedMany } from '@/data/repos/cycleBatch';
import { listSalaryDates } from '@/data/repos/engineInputs';
import { closeCycleRow, listClosedCycles } from '@/data/repos/cycles';
import { listGoals } from '@/data/repos/goals';
import { cycleContaining, cycleFor, type Cycle } from '@/engine/cycle';
import { cycleQuantities } from '@/engine/budget';
import { closeCycle } from '@/engine/cycleClose';
import { addDays } from '@/lib/dateMath';
import { healthOf } from './rollover';

// Financial health from day one: the rollover only writes a health row for a cycle it closes going forward, so a user
// who imported years of history saw an empty page for a month. This closes every FULL cycle from the first booking up to
// the last closed one, with the rollover's own closeCycle / healthOf, salary-snapped like the engine.
//
// Idempotent and resumable: a cycle that is already closed is never rewritten (it only gets a health row if it lacks
// one), and the marker `healthBackfill` (payday | first booking | current cycle start) is written only after the last
// cycle, so a stop part-way leaves rows and the next run carries on; a new payday, older history or a new cycle changes
// the marker and the (cheap) skip-existing pass runs again. Chunked: CHUNK cycles per set of batched reads
// (cycleBatch.ts: a fixed number of statements per chunk), with a yield between chunks so input is never starved.
// ponytail: salary dates cover the last 14 months (listSalaryDates), so older cycles use the nominal payday. There is no
// historical savings balance, so the Buffer of a backfilled cycle is stored as null (the card shows only real points).
// ponytail: the history window for the six-cycle median is the 120 newest closed cycles (ten years).
const CHUNK = 12;
const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

export async function backfillHealth(db: Db, now: Date, o: { maxCycles?: number } = {}): Promise<{ filled: number }> {
  const payday = await getSetting<number>(db, 'payday');
  if (payday == null) return { filled: 0 };
  const [[first]] = (await db.values<[string | null]>(sql`select min(booking_date) from ${transactions}`)) as unknown as [string | null][];
  if (!first) return { filled: 0 };
  const salaryDates = await listSalaryDates(db);
  const current = cycleFor(payday, now, salaryDates);
  const marker = `${payday}|${first}|${current.start}`;
  if ((await getSetting<string>(db, 'healthBackfill')) === marker) return { filled: 0 };

  // Full cycles only: the first one that starts on or after the first booking, up to the one before the current.
  const todo: Cycle[] = [];
  let c = cycleContaining(payday, first, salaryDates);
  if (c.start < first) c = cycleContaining(payday, addDays(c.end, 1), salaryDates);
  for (; c.end < current.start; c = cycleContaining(payday, addDays(c.end, 1), salaryDates)) todo.push(c);

  const [rows, withHealth, history, goals] = await Promise.all([
    db.select({ id: cycles.id, start: cycles.startDate, end: cycles.endDate, closed: cycles.closed }).from(cycles),
    db.select({ cycleId: healthScores.cycleId }).from(healthScores).then((r) => new Set(r.map((x) => x.cycleId))),
    listClosedCycles(db, 120), // newest first
    listGoals(db),
  ]);
  const byStart = new Map(rows.map((r) => [r.start, r]));
  // A row of another payday's boundaries (it changed) overlapping the cycle: left alone, never summarised twice.
  const clashes = (x: Cycle) => rows.some((r) => r.start !== x.start && r.start <= x.end && r.end >= x.start);
  const pending = todo.filter((x) => { const k = byStart.get(x.start); return k ? !k.closed || !withHealth.has(k.id) : !clashes(x); });
  const batch = pending.slice(0, o.maxCycles ?? pending.length);
  const at = now.toISOString();
  let filled = 0;

  for (let i = 0; i < batch.length; i += CHUNK) {
    if (i) await yieldToUi();
    const chunk = batch.slice(i, i + CHUNK);
    const [inputs, actuals, moved] = await Promise.all([loadCycleInputsMany(db, chunk), categoryActualsMany(db, chunk), savingsMovedMany(db, chunk)]);
    const fresh: (typeof healthScores.$inferInsert)[] = [];
    for (const [n, cycle] of chunk.entries()) {
      const known = byStart.get(cycle.start);
      const before = history.filter((h) => h.start < cycle.start).slice(0, 6);
      let id: number, summary;
      if (known?.closed) {
        // Closed by the rollover (before Phase 8, so without health): the stored summary stays as it is.
        id = known.id;
        summary = history.find((h) => h.id === id)?.summary;
        if (!summary) continue;
      } else {
        const q = cycleQuantities(inputs[n]);
        summary = closeCycle(q, cycle, actuals[n], moved[n]);
        // A cycle without a single credit or purchase is a gap in the history, not a month of zeros for the trend.
        if (!known && q.incomeReceivedCents === 0 && q.variableSpentCents === 0) continue;
        if (known) { id = known.id; await closeCycleRow(db, id, summary, q.incomeReceivedCents); }
        else [{ id }] = await db.insert(cycles).values({ startDate: cycle.start, endDate: summary.end, expectedIncomeCents: q.incomeExpectedCents, actualIncomeCents: q.incomeReceivedCents, closed: 1, summaryJson: JSON.stringify(summary) }).returning({ id: cycles.id });
        history.push({ id, start: cycle.start, end: summary.end, summary });
        history.sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0));
      }
      fresh.push({ cycleId: id, ...healthOf(goals, before, summary), bufferMonthsX100: null, computedAt: at });
    }
    if (fresh.length) await db.insert(healthScores).values(fresh);
    filled += fresh.length;
  }
  if (batch.length === pending.length) await setSetting(db, 'healthBackfill', marker);
  return { filled };
}
