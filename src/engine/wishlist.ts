import { addDays } from '@/lib/dateMath';

// Phase 6b Task 4 (phone spec §15.5, build spec §21.5): the wishlist's cooling-off and matching a later bank
// debit to a parked wish. Pure.
export const COOLOFF_DAYS = 7;
export const COOLOFF_LONG_DAYS = 14;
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
}

/** The day a parked wish comes up: 7 days (or the cooling-off setting), at least 14 from € 250. */
export function decideAfter(amountCents: number, createdOn: string, cooloffDays = COOLOFF_DAYS): string {
  return addDays(createdOn.slice(0, 10), amountCents >= COOLOFF_LONG_FROM_CENTS ? Math.max(cooloffDays, COOLOFF_LONG_DAYS) : cooloffDays);
}

export const extendDecide = (decideOn: string, days = COOLOFF_DAYS): string => addDays(decideOn, days);

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9à-ÿ]+/).filter((x) => x.length >= 3);

/** A parked wish (or one marked bought by hand, not linked yet) that a debit pays: amount within 2 % (at least
 *  € 0,50), booked on or after parking, and a word of 3+ letters shared between the wish and the merchant. */
export function matchWish(wishes: WishRow[], tx: { id: number; amountCents: number; displayName: string; bookingDate: string }): WishRow | null {
  if (tx.amountCents >= 0) return null;
  const amount = -tx.amountCents;
  const merchant = words(tx.displayName);
  return wishes.find((w) => (w.status === 'parked' || (w.status === 'bought' && w.transactionId == null))
    && tx.bookingDate >= w.createdAt.slice(0, 10)
    && Math.abs(amount - w.amountCents) <= Math.max(50, w.amountCents * 0.02)
    && words(w.label).some((x) => merchant.includes(x))) ?? null;
}
