import { and, count, eq, gte, isNull, lt, lte } from 'drizzle-orm';
import type { Db } from '../db';
import { alerts, cashLog, categories, cycles, receipts, transactions, wishlist } from '../schema';
import { cycleFor } from '@/engine/cycle';
import { isoWeek, weekBounds, type ReviewInput } from '@/engine/review';
import { occurrenceFrom } from '@/engine/occurrence';
import { addDays, amsterdamWindow } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { listSalaryDates, loadCycleInputs } from './engineInputs';
import { atomic } from '../atomic';
import { listBudgetsWithSpend } from './budgets';
import { listCandidates } from './candidates';
import { getSetting, setSetting } from './settings';

/** Phase 6b Task 8 (§15.6): the Sunday review's inputs — this week (Monday to today), the next 7 days and the
 *  open housekeeping. */
export async function reviewInputFor(db: Db, now: Date): Promise<ReviewInput> {
  const today = amsterdamDay(now);
  const { weekStart } = weekBounds(today);
  const cycle = cycleFor((await getSetting<number>(db, 'payday')) ?? null, now, await listSalaryDates(db));
  const inputs = await loadCycleInputs(db, cycle);

  // Variable spend this week: debits in variable categories that are not a fixed cost, plus cash noted by hand.
  const week = await db.select({ name: transactions.displayName, raw: transactions.descriptionRaw, cents: transactions.amountCents })
    .from(transactions).innerJoin(categories, eq(transactions.categoryId, categories.id))
    .where(and(gte(transactions.bookingDate, weekStart), lte(transactions.bookingDate, today), lt(transactions.amountCents, 0), eq(categories.kind, 'variable'), isNull(transactions.commitmentId)));
  const win = amsterdamWindow(weekStart, today);
  const cash = await db.select({ cents: cashLog.amountCents }).from(cashLog).where(and(gte(cashLog.spentAt, win.from), lt(cashLog.spentAt, win.to)));
  const byMerchant = new Map<string, number>();
  for (const t of week) byMerchant.set(t.name ?? t.raw, (byMerchant.get(t.name ?? t.raw) ?? 0) - t.cents);

  const horizon = addDays(today, 7);
  const upcoming = inputs.commitments.flatMap((c) => {
    const d = occurrenceFrom(c, addDays(today, 1), 1);
    return d && d <= horizon ? [{ label: c.label, date: d, amountCents: c.amountCents }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));

  const [tx] = await db.select({ n: count() }).from(transactions).where(eq(transactions.needsReview, 1));
  const toCheck = await db.select({ id: receipts.id }).from(receipts).where(eq(receipts.status, 'needs_review')).orderBy(receipts.id);
  const [wishes] = await db.select({ n: count() }).from(wishlist).where(and(eq(wishlist.status, 'parked'), lte(wishlist.decideAfter, today)));
  const limitsCents = (await listBudgetsWithSpend(db, cycle.start, cycle.end)).reduce((a, b) => a + b.limitCents, 0);

  return {
    variableThisWeekCents: week.reduce((a, t) => a - t.cents, 0) + cash.reduce((a, c) => a + c.cents, 0),
    limitsCents,
    cycleDays: cycle.days,
    topMerchants: [...byMerchant].map(([name, cents]) => ({ name, cents })).sort((a, b) => b.cents - a.cents),
    upcoming,
    balanceCents: inputs.balanceNowCents,
    housekeeping: { needsReviewTx: tx?.n ?? 0, needsReviewReceipts: toCheck.length, firstReceiptId: toCheck[0]?.id ?? null, candidates: (await listCandidates(db, false)).length, wishesToDecide: wishes?.n ?? 0 },
  };
}

/** "Klaar": this ISO week is done (Today's card and the reminder stop), and the note joins the cycle's notes. */
export async function markReviewCompleted(db: Db, now: Date, note: string | null): Promise<void> {
  const today = amsterdamDay(now);
  const text = note?.trim();
  // One transaction: a failed note leaves the week open and the reminder alive, so the owner can try again.
  await atomic(db, async () => {
    await setSetting(db, 'review.completedWeek', isoWeek(today));
    await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(and(eq(alerts.kind, 'weekly_review'), isNull(alerts.acknowledgedAt)));
    if (!text) return;
    const [cycle] = await db.select({ id: cycles.id, note: cycles.note }).from(cycles).where(and(lte(cycles.startDate, today), gte(cycles.endDate, today))).limit(1);
    if (cycle) await db.update(cycles).set({ note: cycle.note ? `${cycle.note}\n${text}` : text }).where(eq(cycles.id, cycle.id));
  });
}
