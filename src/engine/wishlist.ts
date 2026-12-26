import { addDays, amsterdamDay } from '@/lib/dateMath';

// Phase 6b Task 4 (phone spec §15.5, build spec §21.5): the wishlist's cooling-off and matching a later bank
// debit to a parked wish. Pure.
export const COOLOFF_DAYS = 7;
export const COOLOFF_LONG_DAYS = 14;
/** When a wish comes up on its day (services/alerts/rules.ts), local time. */
export const WISH_REMINDER_AT = '18:00';
export const COOLOFF_LONG_FROM_CENTS = 25000; // "14 dagen vanaf € 250"

export interface WishRow {
  id: number;
  label: string;
  amountCents: number;
  categoryId: number | null;
  url: string | null;
  createdAt: string; // yyyy-MM-dd or ISO timestamp; compared by its date
  decideAfter: string;
  status: 'parked' | 'bought' | 'dropped';
  decidedAt: string | null;
  transactionId: number | null;
  // Clarity C7, of a wish saved from "Can I afford it?".
  fitsOn?: string | null; // the payday it is expected to fit; null: the day it comes up is the owner's own
  yourCents?: number | null; // your part of a shared thing; null: all of `amountCents` is yours
  goalId?: number | null; // the goal of its saving plan
}

/** The day a parked wish comes up: 7 days (or the cooling-off setting), at least 14 from € 250. */
export function decideAfter(amountCents: number, createdOn: string, cooloffDays = COOLOFF_DAYS): string {
  return addDays(createdOn.slice(0, 10), amountCents >= COOLOFF_LONG_FROM_CENTS ? Math.max(cooloffDays, COOLOFF_LONG_DAYS) : cooloffDays);
}

/** What a wish is saved from: the answer, the payday it fits, and the day of buying that was asked about. `fitsToday`: of a later day, it would fit today as well. */
export interface SavedFrom { answer: 'yes' | 'notYet' | 'no'; fitsOn: string | null; day: string; fitsToday?: boolean }
/**
 * When a wish saved from "Can I afford it?" comes up (Clarity C7, C-64). On the payday it fits; the reminders move that day (services/wishes/reminders.ts). One that
 * fits on no day that is known: after its cooling-off, and by them on the first day it does. One that fits already is saved to be thought over: after its cooling-off,
 * and not before the day that was asked about, or the payday after it on which it fits. That day is the owner's own (`fitsOn` null), or the first sync would remind of
 * it the same evening.
 */
export function comesUp(from: SavedFrom, cooledOff: string): { fitsOn: string | null; decideAfter: string } {
  if (from.answer === 'yes' || from.fitsToday) {
    const own = from.fitsOn ?? from.day;
    return { fitsOn: null, decideAfter: own > cooledOff ? own : cooledOff };
  }
  const day = from.fitsOn ?? cooledOff;
  return { fitsOn: day, decideAfter: day };
}

export const extendDecide = (decideOn: string, days = COOLOFF_DAYS): string => addDays(decideOn, days);

/** A price that can be this one: within 2 %, or € 0,50. */
export const priceMargin = (cents: number): number => Math.max(50, cents * 0.02);
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x.length >= 3);

/** Marked bought, and nobody knows its debit yet. */
const unpaid = (w: WishRow) => w.status === 'bought' && w.transactionId == null;

/** A bank can show a payment before the owner marks the thing as bought, and some time after it. */
const PAID_BEFORE_DAYS = 3;
const PAID_AFTER_DAYS = 31;

/**
 * The wishes that a debit of `day` can still pay, in the order in which one is taken (Clarity C7, C-62): what was marked bought in the month before, the newest first; then
 * those with a saving plan; then the rest, the oldest first. A second wish for the same thing is what the owner did last, and a plan that goes on after its thing was
 * paid takes it off twice. A thing bought longer ago counts no more, so it does not go before a plan.
 */
export const openWishes = (wishes: readonly WishRow[], day: string): WishRow[] => {
  const rank = (w: WishRow) => (unpaid(w) && w.decidedAt && addDays(amsterdamDay(new Date(w.decidedAt)), PAID_AFTER_DAYS) >= day ? 0 : w.goalId != null && w.status === 'parked' ? 1 : 2);
  return wishes.filter((w) => w.status === 'parked' || unpaid(w))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? (b.decidedAt ?? '').localeCompare(a.decidedAt ?? '') || b.id - a.id : a.id - b.id));
};

/** The open wishes a debit could pay: amount within 2 % (at least € 0,50) and booked on or after parking. */
export function wishesWithin(wishes: WishRow[], tx: { amountCents: number; bookingDate: string }): WishRow[] {
  return openWishes(wishes, tx.bookingDate).filter((w) => tx.amountCents < 0 && tx.bookingDate >= w.createdAt.slice(0, 10) && Math.abs(-tx.amountCents - w.amountCents) <= priceMargin(w.amountCents));
}

/** Of these prices and days (`to` null: no last one); `near`: the day around which to look first. */
export interface AskedDebits { near: string; from: string; to: string | null; minCents: number; maxCents: number }
/**
 * The debits that the owner is asked about for this wish, on their price alone (C-63): it was marked bought, or it has a saving plan, so what is not tied to it counts
 * twice. Null: a wish of which nobody is asked.
 */
export function askedDebits(w: WishRow): AskedDebits | null {
  const price = { minCents: Math.ceil(w.amountCents - priceMargin(w.amountCents)), maxCents: Math.floor(w.amountCents + priceMargin(w.amountCents)) };
  if (unpaid(w) && w.decidedAt) {
    const day = amsterdamDay(new Date(w.decidedAt));
    return { ...price, near: day, from: addDays(day, -PAID_BEFORE_DAYS), to: addDays(day, PAID_AFTER_DAYS) };
  }
  return w.status === 'parked' && w.goalId != null ? { ...price, near: w.decideAfter, from: w.createdAt.slice(0, 10), to: null } : null;
}

/**
 * The saving plan of a thing that is asked about by its name and `yourCents` of its price (C-72): every word of the shorter name stands in the other one, and the
 * price is the same one. "Rome" is "Weekend in Rome"; "Blue shoes" is not "Red shoes", for what is put aside for another thing would be a wrong yes.
 */
export function planOfThing<P extends { label: string; targetCents: number }>(plans: readonly P[], name: string, yourCents: number): P | undefined {
  const same = (label: string) => {
    const [a, b] = [words(name), words(label)].sort((x, y) => x.length - y.length);
    return a.length ? a.every((x) => b.includes(x)) : name.trim().toLowerCase() === label.trim().toLowerCase(); // "TV" has no such words
  };
  return plans.find((p) => name.trim() !== '' && Math.abs(yourCents - p.targetCents) <= priceMargin(p.targetCents) && same(p.label));
}

/** The wish a debit pays: one within the filters above that shares a word of 3+ letters with the merchant. */
export function matchWish(wishes: WishRow[], tx: { id: number; amountCents: number; displayName: string; bookingDate: string }): WishRow | null {
  const merchant = words(tx.displayName);
  return wishesWithin(wishes, tx).find((w) => words(w.label).some((x) => merchant.includes(x))) ?? null;
}
