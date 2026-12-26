import { daysBetween, monthlyOn } from '@/lib/dateMath';
import type { CommitmentRow } from './budget';

/**
 * How many days from its due day a linked debit still pays a fixed cost: 7 for a monthly one (DECISIONS ruling C: the rent of payday
 * is often debited the day before), 14 for a quarterly or yearly one. The alerts, the Agenda, Due and "still to pay" all go by this.
 */
export const paidWindowDays = (cadence: CommitmentRow['cadence']): number => (cadence === 'monthly' ? 7 : 14);

export const debitPays = (debitDay: string, due: string, cadence: CommitmentRow['cadence']): boolean => Math.abs(daysBetween(debitDay, due)) <= paidWindowDays(cadence);

/** The next instalment of a debt that has only a day of the month (a credit card, a loan): the coming one, or the one after it when its debit came early. */
export function nextInstalmentDay(dueDay: number, lastPaid: string | null | undefined, today: string): string {
  const from = (y: number, m: number) => [monthlyOn(y, m, dueDay), monthlyOn(y, m + 1, dueDay)];
  const [y, m] = today.split('-').map(Number);
  const next = from(y, m).find((d) => d >= today)!;
  if (!lastPaid || !debitPays(lastPaid, next, 'monthly')) return next;
  const [ny, nm] = next.split('-').map(Number);
  return from(ny, nm)[1];
}
