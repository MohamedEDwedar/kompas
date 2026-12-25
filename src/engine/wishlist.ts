import { addDays } from '@/lib/dateMath';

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

export const extendDecide = (decideOn: string, days = COOLOFF_DAYS): string => addDays(decideOn, days);

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9à-ÿ]+/).filter((x) => x.length >= 3);

/** The open wishes (parked, or bought by hand and not linked yet) a debit could pay: amount within 2 % (at least
 *  € 0,50) and booked on or after parking. */
export function wishesWithin(wishes: WishRow[], tx: { amountCents: number; bookingDate: string }): WishRow[] {
  if (tx.amountCents >= 0) return [];
  const amount = -tx.amountCents;
  return wishes.filter((w) => (w.status === 'parked' || (w.status === 'bought' && w.transactionId == null))
    && tx.bookingDate >= w.createdAt.slice(0, 10)
    && Math.abs(amount - w.amountCents) <= Math.max(50, w.amountCents * 0.02));
}

/** The wish a debit pays: one within the filters above that shares a word of 3+ letters with the merchant. */
export function matchWish(wishes: WishRow[], tx: { id: number; amountCents: number; displayName: string; bookingDate: string }): WishRow | null {
  const merchant = words(tx.displayName);
  return wishesWithin(wishes, tx).find((w) => words(w.label).some((x) => merchant.includes(x))) ?? null;
}
