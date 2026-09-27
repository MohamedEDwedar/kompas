import { and, desc, eq, gte, lte } from 'drizzle-orm';
import type { Db } from '../db';
import { goals, incomeSources, transactions } from '../schema';
import type { Cycle } from '@/engine/cycle';
import { paydayNudge } from '@/engine/payday';
import { amsterdamDay } from '@/lib/dates';
import { savingsMoved } from './engineInputs';
import { getSetting } from './settings';

/** Phase 6b Task 7 (§15.2): the payday banner for this cycle — the main income's credit, the Buffer goal and
 *  what already moved to the owner's savings accounts. */
export async function saveNudgeFor(db: Db, cycle: Cycle, now: Date, payday: number | null) {
  const [primary] = await db.select({ id: incomeSources.id }).from(incomeSources).where(and(eq(incomeSources.isPrimary, 1), eq(incomeSources.active, 1))).limit(1);
  const [salary] = primary
    ? await db.select({ d: transactions.bookingDate }).from(transactions)
      .where(and(eq(transactions.incomeSourceId, primary.id), gte(transactions.bookingDate, cycle.start), lte(transactions.bookingDate, cycle.end)))
      .orderBy(desc(transactions.bookingDate)).limit(1)
    : [];
  const [buffer] = await db.select({ label: goals.label, monthlyCents: goals.monthlyContributionCents }).from(goals).where(and(eq(goals.isBuffer, 1), eq(goals.active, 1))).limit(1);
  return paydayNudge({
    today: amsterdamDay(now),
    cycleStart: cycle.start,
    salaryDate: salary?.d ?? null,
    goal: buffer ?? null,
    movedCents: buffer ? await savingsMoved(db, cycle) : 0,
    dismissedFor: (await getSetting<string>(db, 'paydayBannerDismissed')) ?? null,
    payday,
  });
}
