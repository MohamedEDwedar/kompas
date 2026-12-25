import { daysBetween } from '@/lib/dateMath';
import type { CommitmentRow } from './budget';

/** How many days from its due day a linked debit still pays a fixed cost. */
export const paidWindowDays = (_cadence: CommitmentRow['cadence']): number => 7;

export const debitPays = (debitDay: string, due: string, cadence: CommitmentRow['cadence']): boolean => Math.abs(daysBetween(debitDay, due)) <= paidWindowDays(cadence);
