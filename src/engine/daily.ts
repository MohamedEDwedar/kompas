import { daysBetween } from '@/lib/dateMath';

export interface DailyRow { bookingDate: string; amountCents: number; categoryKey: string | null; incomeSourceId: number | null; commitmentId: number | null }

/**
 * kompas-ui-spec.md §4 DayBars: variable spend per cycle day, from `cycleStart` up to and including
 * `today` (one entry per day, 0 when nothing was spent). Only debits in a variable (budgeted) category
 * count; income, fixed costs (a commitment) and other categories are left out, the same money that
 * `safeToSpend` calls "variable spent".
 */
export function dailySpendCents(rows: DailyRow[], cycleStart: string, today: string, variableKeys: Set<string>): number[] {
  const days = Math.max(0, daysBetween(cycleStart, today) + 1);
  const out = new Array<number>(days).fill(0);
  for (const r of rows) {
    if (r.amountCents >= 0 || r.incomeSourceId != null || r.commitmentId != null || !r.categoryKey || !variableKeys.has(r.categoryKey)) continue;
    const i = daysBetween(cycleStart, r.bookingDate.slice(0, 10));
    if (i >= 0 && i < days) out[i] += -r.amountCents;
  }
  return out;
}
