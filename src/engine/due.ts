import type { AgendaPayment } from './agenda';
import type { IncomeRow } from './budget';

export const DUE_DAYS = 60;
export interface DueItem extends AgendaPayment { certain: boolean; leftAfterCents: number | null; short: boolean }

export function dueList(_i: { payments: readonly AgendaPayment[]; today: string; days?: number; incomes: readonly IncomeRow[]; balanceNowCents: number | null; perDayCents: number }): DueItem[] {
  return [];
}
