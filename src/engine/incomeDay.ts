import { addDays } from '@/lib/dateMath';
import { incomeBetween, type IncomeRow } from './budget';
import type { Cycle } from './cycle';

// The day an income comes against the day it should: up to ten days early, or some days late. The one place for it: Due, "Can I afford it?" and the notices. Pure.

/** An income booked this many days before its day is that day's: before Christmas a salary comes about a week early. An income of the month before is further away. */
export const EARLY_DAYS = 10;
/** One that is not booked on its day is still to come for this many days (a weekend, a holiday). After that nobody knows. */
export const LATE_DAYS = 5;
/** The bank shows an income when it has booked it in this many days. One typed by hand may never be seen, so nothing is expected of it. */
export const SEEN_DAYS = 45;

/** An income the bank has shown lately: its paydays up to and including `until` bring nothing more. `credited`: the day of the newest payment of the same payer, of any amount. */
export interface Received { incomeId: number; until: string; credited?: string }

/** The later of two days. */
const later = (a: string, b: string) => (a > b ? a : b);

/**
 * What an income still brings of a payday that has come, today's included: Kompas would count it as in the balance, and until it is booked every row of Due is then a salary
 * too low (K-12). Not when something came of the payer on the day or after it: however little, that is what there is.
 */
export function stillToCome(income: IncomeRow, received: Received | undefined, today: string): number {
  if (!received) return 0;
  const from = later(addDays(today, -LATE_DAYS), addDays(later(received.until, received.credited ?? ''), 1));
  return from > today ? 0 : incomeBetween([income], from, today);
}

/**
 * The days whose transfers to savings are those of the period: from the day its salary came, when that was 4 to 10 days early (up to three days early starts the period itself), and
 * up to the day before the next one comes. `salaryDates`: the main income's, newest first. A credit in the first days of the period is its salary; an earlier one was something else.
 */
export function savingDays(cycle: Pick<Cycle, 'start' | 'end'>, salaryDates: readonly string[]): { start: string; end: string } {
  const from = (payday: string) => (salaryDates.some((d) => d >= payday && d <= addDays(payday, LATE_DAYS)) ? payday : salaryDates.find((d) => d < payday && d >= addDays(payday, -EARLY_DAYS)) ?? payday);
  return { start: from(cycle.start), end: addDays(from(addDays(cycle.end, 1)), -1) };
}
