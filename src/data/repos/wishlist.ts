import { and, asc, between, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { comesUp, COOLOFF_DAYS, decideAfter, extendDecide, type AskedDebits, type SavedFrom, type WishRow } from '@/engine/wishlist';
import type { SavingPlan } from '@/engine/afford';
import { amsterdamDay } from '@/lib/dates';
import { atomic } from '../atomic';
import { getSetting } from './settings';
import { dropPendingAlerts } from './alerts';
import { dropWishQuestions, settleWishQuestions } from './questions';
import { recordLocalChange } from '@/sharing/record';
import type { Db } from '../db';
import { categories, goals, transactions, wishlist } from '../schema';
import { closePlan } from './wishPlans';

export interface WishlistRow {
  id: number;
  label: string;
  amountCents: number;
  categoryKey: string | null;
  decideAfter: string;
  status: 'parked' | 'bought' | 'dropped';
  createdAt: string;
  fitsOn: string | null;
  yourCents: number | null;
  goalId: number | null;
}

/** Your part, at most the whole price: a partner can lower that after you saved the wish. */
const partOf = (w: { amountCents: number; yourCents: number | null }): number | null => (w.yourCents == null ? null : Math.min(w.yourCents, w.amountCents));

export async function listWishlist(db: Db): Promise<WishlistRow[]> {
  const rows = await db
    .select({ id: wishlist.id, label: wishlist.label, amountCents: wishlist.amountCents, decideAfter: wishlist.decideAfter, status: wishlist.status, createdAt: wishlist.createdAt, fitsOn: wishlist.fitsOn, yourCents: wishlist.yourCents, goalId: wishlist.goalId, categoryKey: categories.key })
    .from(wishlist)
    .leftJoin(categories, eq(wishlist.categoryId, categories.id));
  return rows.map((w) => ({ ...w, yourCents: partOf(w), categoryKey: w.categoryKey ?? null }));
}

// Phase 6b Task 4 (§15.5): the full rows, and the Wish / WishDecide sheets' writes.
export async function listWishes(db: Db): Promise<WishRow[]> {
  const rows = await db.select().from(wishlist).orderBy(asc(wishlist.id));
  return rows.map((w) => ({ id: w.id, label: w.label, amountCents: w.amountCents, categoryId: w.categoryId, url: w.url, createdAt: w.createdAt, decideAfter: w.decideAfter, status: w.status, decidedAt: w.decidedAt, transactionId: w.transactionId, fitsOn: w.fitsOn, yourCents: partOf(w), goalId: w.goalId }));
}

/**
 * `from`: the answer of "Can I afford it?" it was saved from, which says when it comes up; `fitsOn`: on that day; neither: after its cooling-off. `amountCents` is the
 * full price, also with `yourCents`.
 */
export async function addWish(db: Db, w: { label: string; amountCents: number; categoryId?: number | null; url?: string | null; from?: SavedFrom; fitsOn?: string | null; yourCents?: number | null; goalId?: number }, now: Date): Promise<number> {
  const cooledOff = decideAfter(w.amountCents, amsterdamDay(now), (await getSetting<number>(db, 'wishlist.cooloff_days')) ?? COOLOFF_DAYS);
  const up = w.from ? comesUp(w.from, cooledOff) : { fitsOn: w.fitsOn ?? null, decideAfter: w.fitsOn ?? cooledOff };
  const [row] = await db.insert(wishlist).values({
    label: w.label, amountCents: w.amountCents, categoryId: w.categoryId ?? null, url: w.url ?? null, yourCents: w.yourCents ?? null, goalId: w.goalId ?? null, ...up,
    createdAt: now.toISOString(), status: 'parked', updatedAt: now.toISOString(),
  }).returning({ id: wishlist.id });
  await recordLocalChange(db, 'wish', row.id, 'created', now);
  return row.id;
}

/**
 * "Save as a savings goal" (Clarity C7, P-5): a goal that counts in the periods of the plan only, and the wish it is for. The goal saves your part and stays on
 * this phone: a shared one would come off your partner's Left to spend too. The wish has the whole price and comes up on the day the plan is ready.
 */
export const savePlannedWish = (db: Db, w: { label: string; fullCents: number; yourCents: number; plan: SavingPlan }, now: Date): Promise<number> => atomic(db, async () => {
  const [{ id: goalId }] = await db.insert(goals).values({
    label: w.label, targetCents: w.yourCents, monthlyContributionCents: w.plan.perPeriodCents, startsOn: w.plan.startsOn, deadline: w.plan.readyOn, isBuffer: 0, active: 1, private: 1, updatedAt: now.toISOString(),
  }).returning({ id: goals.id });
  return addWish(db, { label: w.label, amountCents: w.fullCents, yourCents: w.yourCents < w.fullCents ? w.yourCents : null, fitsOn: w.plan.readyOn, goalId }, now);
});

/** A wish is bought on `day` or let go, and its saving plan ends with it: both or neither, or the money would be taken off twice, or never. */
const closeWish = (db: Db, id: number, set: { status: 'bought' | 'dropped'; transactionId?: number }, day: string, now: Date): Promise<void> => atomic(db, async () => {
  const [w] = await db.select({ amountCents: wishlist.amountCents, goalId: wishlist.goalId }).from(wishlist).where(eq(wishlist.id, id));
  const saved = await closePlan(db, w?.goalId, day, now);
  await db.update(wishlist).set({ ...set, decidedAt: now.toISOString(), updatedAt: now.toISOString(), ...(saved != null && set.status === 'bought' && { savedCents: Math.min(saved, w.amountCents) }) }).where(eq(wishlist.id, id));
  if (set.transactionId != null || set.status === 'dropped') await settleWishQuestions(db, id, set.transactionId, now);
});

/** What Undo needs to put a thing marked bought back as it was. `wasWish`: it was one of the wishes; else it goes. `plan`: its saving plan, and its last day before that was moved. */
export interface Bought { id: number; wasWish: boolean; plan: { goalId: number; deadline: string } | null }

/** "Bought" on a wish. */
export async function buyWish(db: Db, id: number, now: Date): Promise<Bought> {
  const [plan] = await db.select({ goalId: goals.id, deadline: goals.deadline }).from(wishlist).innerJoin(goals, eq(goals.id, wishlist.goalId)).where(and(eq(wishlist.id, id), eq(goals.active, 1)));
  await decideWish(db, id, 'bought', now);
  return { id, wasWish: true, plan: plan?.deadline ? { goalId: plan.goalId, deadline: plan.deadline } : null };
}

/** "I bought it" on a yes (C-39): it counts as bought at once, until its debit comes in. It never was a wish, so it stays on this phone. */
export async function buyNow(db: Db, w: { label: string; amountCents: number; yourCents: number | null }, now: Date): Promise<Bought> {
  const at = now.toISOString();
  const [{ id }] = await db.insert(wishlist).values({ label: w.label, amountCents: w.amountCents, yourCents: w.yourCents, createdAt: at, decideAfter: amsterdamDay(now), status: 'bought', decidedAt: at, private: 1, updatedAt: at }).returning({ id: wishlist.id });
  return { id, wasWish: false, plan: null };
}

/** Undo of either (C-59): the wish waits again, and its saving plan is whole, its ready day too. Once the debit is known it is bought, and nothing changes. */
export const undoBought = (db: Db, b: Bought, now: Date): Promise<void> => atomic(db, async () => {
  const open = and(eq(wishlist.id, b.id), eq(wishlist.status, 'bought'), isNull(wishlist.transactionId));
  const [back] = b.wasWish
    ? await db.update(wishlist).set({ status: 'parked', decidedAt: null, savedCents: null, updatedAt: now.toISOString() }).where(open).returning({ id: wishlist.id })
    : await db.delete(wishlist).where(open).returning({ id: wishlist.id });
  if (!back) return;
  await dropWishQuestions(db, b.id);
  if (!b.wasWish) return;
  if (b.plan) await db.update(goals).set({ active: 1, deadline: b.plan.deadline, updatedAt: now.toISOString() }).where(eq(goals.id, b.plan.goalId));
  await recordLocalChange(db, 'wish', b.id, { status: 'parked', decidedAt: null }, now);
});

/** The waiting wish of a saving plan: what was asked about on the sheet is that very thing (C-72). */
export async function wishOfPlan(db: Db, goalId: number): Promise<number | null> {
  const [w] = await db.select({ id: wishlist.id }).from(wishlist).where(and(eq(wishlist.goalId, goalId), eq(wishlist.status, 'parked'))).limit(1);
  return w?.id ?? null;
}

/** A debit that may have paid for a thing (C-63). `payee`: as the bank names it. */
export interface LikelyDebit { id: number; amountCents: number; day: string; payee: string }
/** The debits of these prices and days that are tied to nothing: no wish, no fixed cost, and no move to an own account or to savings. */
export async function debitsLike(db: Db, wants: readonly AskedDebits[]): Promise<LikelyDebit[]> {
  const t = transactions;
  const rows = await db.select({ id: t.id, amountCents: t.amountCents, day: t.bookingDate, displayName: t.displayName, counterpartyName: t.counterpartyName, descriptionRaw: t.descriptionRaw })
    .from(t).leftJoin(categories, eq(categories.id, t.categoryId))
    .where(and(
      or(...wants.map((w) => and(between(t.amountCents, -w.maxCents, -w.minCents), gte(t.bookingDate, w.from), w.to == null ? undefined : lte(t.bookingDate, w.to)))),
      isNull(t.commitmentId), ne(t.merchantKey, 'transfer:own'), or(isNull(t.categoryId), inArray(categories.kind, ['fixed', 'variable'])),
      sql`${t.merchantKey} not in (select merchant_key from commitments where active = 1 and merchant_key is not null)`,
      sql`${t.id} not in (select transaction_id from wishlist where transaction_id is not null)`));
  return rows.map(({ id, amountCents, day, displayName, counterpartyName, descriptionRaw }) => ({ id, amountCents, day, payee: displayName ?? counterpartyName ?? descriptionRaw }));
}

/** The saving plan of a wish ends as when it is let go, and the wish stays (C-50). It keeps its day: the reminders move that to one on which it fits by itself. Only this phone's. */
const stopSaving = (db: Db, id: number, now: Date): Promise<void> => atomic(db, async () => {
  const [w] = await db.select({ goalId: wishlist.goalId }).from(wishlist).where(eq(wishlist.id, id));
  await closePlan(db, w?.goalId, amsterdamDay(now), now);
  await db.update(wishlist).set({ goalId: null, updatedAt: now.toISOString() }).where(eq(wishlist.id, id));
});

/** Gekocht / Laten gaan close the wish; Nog 7 dagen moves its decide date and returns it: from then on that day is the owner's own, not the one it was expected to fit. */
export async function decideWish(db: Db, id: number, outcome: 'bought' | 'dropped' | 'wait' | 'stop', now: Date): Promise<string | null> {
  await dropPendingAlerts(db, `wish_decide:${id}:`, now); // the next evaluation writes the new date, if any
  if (outcome === 'wait') {
    const [w] = await db.select({ d: wishlist.decideAfter }).from(wishlist).where(eq(wishlist.id, id));
    if (!w) return null;
    const next = extendDecide(w.d > amsterdamDay(now) ? w.d : amsterdamDay(now));
    await db.update(wishlist).set({ decideAfter: next, fitsOn: null, updatedAt: now.toISOString() }).where(eq(wishlist.id, id));
    return next;
  }
  if (outcome === 'stop') {
    await stopSaving(db, id, now);
    return null;
  }
  await closeWish(db, id, { status: outcome }, amsterdamDay(now), now);
  await recordLocalChange(db, 'wish', id, { status: outcome, decidedAt: now.toISOString() }, now);
  return null;
}

/** The day a waiting wish is expected to fit has moved, and with it the day it comes up. Only this phone's, so the household is not told. */
export async function moveWishDay(db: Db, id: number, day: string, now: Date): Promise<void> {
  await db.update(wishlist).set({ fitsOn: day, decideAfter: day, updatedAt: now.toISOString() }).where(eq(wishlist.id, id));
}

export async function linkWishTransaction(db: Db, id: number, transactionId: number, now: Date): Promise<void> {
  // The purchase counts in the period the bank booked it in, so its plan ends there.
  const [t] = await db.select({ day: transactions.bookingDate }).from(transactions).where(eq(transactions.id, transactionId));
  await closeWish(db, id, { status: 'bought', transactionId }, t?.day ?? amsterdamDay(now), now);
  await recordLocalChange(db, 'wish', id, { status: 'bought', decidedAt: now.toISOString() }, now); // the transaction id never leaves the phone
}

/** Phase 8 (chat): the same wish parked less than a minute ago, so a repeated tool call adds it once. */
export async function recentWishId(db: Db, label: string, amountCents: number, now: Date): Promise<number | null> {
  const since = new Date(now.getTime() - 60_000).toISOString();
  const [row] = await db.select({ id: wishlist.id }).from(wishlist).where(and(eq(wishlist.label, label), eq(wishlist.amountCents, amountCents), gte(wishlist.createdAt, since), lte(wishlist.createdAt, now.toISOString()))).limit(1);
  return row?.id ?? null;
}
