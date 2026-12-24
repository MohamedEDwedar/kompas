// C10: a price rise on a fixed cost. Pure: what counts as a rise, and whether a debit can be the cost's own payment.
import { occurrencesBetween } from '@/engine/occurrence';
import { addDays } from '@/lib/dateMath';

const MIN_RISE_CENTS = 100; // at least one euro
const MIN_RISE_PERCENT = 3; // and more than 3 percent
export const MAX_TIMES = 3; // the linker attaches every debit of the merchant: above this it is another purchase
export const DUE_WINDOW_DAYS = 7; // a cost's payment lies this close to its due day
export const NO_DUE_DAY_LOOKBACK = 14; // without a due day: a normal payment this recent means the larger one is extra

/** The new debit is more than 3 % and at least one euro above the recorded amount. Integer cents only. */
export function isPriceRise(recordedCents: number, paidCents: number): boolean {
  if (recordedCents <= 0) return false;
  const diff = paidCents - recordedCents;
  return diff >= MIN_RISE_CENTS && diff * 100 > recordedCents * MIN_RISE_PERCENT;
}

/** A normal payment: less than € 1 or at most 3 % off the recorded amount, either way. Never also a rise. */
export function isAboutRecorded(recordedCents: number, paidCents: number): boolean {
  if (recordedCents <= 0) return false;
  const off = Math.abs(paidCents - recordedCents);
  return off < MIN_RISE_CENTS || off * 100 <= recordedCents * MIN_RISE_PERCENT;
}

/** One per fixed cost and new amount: the price rise's dedupe key, which an invoice about the same change looks for. */
export const priceRiseKey = (commitmentId: number, toCents: number) => `commitment_price_rise:${commitmentId}:${toCents}`;

export interface LinkedDebit { id: number; d: string; cents: number } // cents as paid (positive)
export interface RecordedCost { id: number; label: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; dueDay: number | null; dueMonth: number | null }

/**
 * Whether `debit` shows the cost's new price, and then the days in which a normal payment would show it was an extra
 * purchase after all. `others` are all the cost's linked debits. With a due day the debit lies within a week of an
 * occurrence with no normal payment in that week either side; without one, none in the 14 days before it.
 */
export function riseWindow(c: RecordedCost, debit: LinkedDebit, others: LinkedDebit[]): { windowFrom: string; windowTo: string } | null {
  if (!isPriceRise(c.amountCents, debit.cents) || debit.cents > c.amountCents * MAX_TIMES) return null;
  let windowFrom: string, windowTo: string, lookTo: string;
  if (c.dueDay != null) {
    const [due] = occurrencesBetween({ ...c, categoryKey: '' }, addDays(debit.d, -DUE_WINDOW_DAYS), addDays(debit.d, DUE_WINDOW_DAYS));
    if (!due) return null;
    windowFrom = addDays(due, -DUE_WINDOW_DAYS);
    windowTo = lookTo = addDays(due, DUE_WINDOW_DAYS);
  } else {
    windowFrom = addDays(debit.d, -NO_DUE_DAY_LOOKBACK);
    windowTo = addDays(debit.d, NO_DUE_DAY_LOOKBACK);
    lookTo = debit.d;
  }
  const paid = others.some((o) => o.id !== debit.id && o.d >= windowFrom && o.d <= lookTo && isAboutRecorded(c.amountCents, o.cents));
  return paid ? null : { windowFrom, windowTo };
}
