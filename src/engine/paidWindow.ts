import { daysBetween } from '@/lib/dateMath';
import type { CommitmentRow } from './budget';

/**
 * How many days from its due day a linked debit still pays a fixed cost: 7 for a monthly one (DECISIONS ruling C: the rent of payday
 * is often debited the day before), 14 for a quarterly or yearly one. The alerts, the Agenda and Due all go by this.
 */
export const paidWindowDays = (cadence: CommitmentRow['cadence']): number => (cadence === 'monthly' ? 7 : 14);

export const debitPays = (debitDay: string, due: string, cadence: CommitmentRow['cadence']): boolean => Math.abs(daysBetween(debitDay, due)) <= paidWindowDays(cadence);

/** Of a cost's debits the one that paid the bill of `due`: the nearest day in that window, and of two on one day the nearest amount (something else can have been paid to the same firm). */
export function debitOfBill<T extends { day: string; cents: number }>(debits: readonly T[], bill: { due: string; cents: number; cadence: CommitmentRow['cadence'] }): T | undefined {
  const off = (d: T) => Math.abs(daysBetween(d.day, bill.due)), apart = (d: T) => Math.abs(d.cents - bill.cents);
  return debits.filter((d) => debitPays(d.day, bill.due, bill.cadence)).sort((a, b) => off(a) - off(b) || apart(a) - apart(b))[0];
}
