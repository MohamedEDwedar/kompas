import { daysBetween } from '@/lib/dateMath';
import type { CommitmentRow } from './budget';

/**
 * How many days from its due day a linked debit still pays a fixed cost: 7 for a monthly one (DECISIONS ruling C: the rent of payday
 * is often debited the day before), 14 for a quarterly or yearly one. The alerts, the Agenda, Due and "still to pay" all go by this.
 */
export const paidWindowDays = (cadence: CommitmentRow['cadence']): number => (cadence === 'monthly' ? 7 : 14);

export const debitPays = (debitDay: string, due: string, cadence: CommitmentRow['cadence']): boolean => Math.abs(daysBetween(debitDay, due)) <= paidWindowDays(cadence);
