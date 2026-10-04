import { nextMonthlyOccurrence } from '@/lib/dateMath';

/** The next instalment of a liability: this month's due day if not past, else next month's (a due day past
 *  the month's end falls on its last day). Null until both the amount and the day are known. */
export function nextInstalment(l: { instalmentCents: number | null; dueDay: number | null }, now: Date): { amountCents: number; date: string } | null {
  if (l.instalmentCents == null || l.dueDay == null) return null;
  return { amountCents: l.instalmentCents, date: nextMonthlyOccurrence(l.dueDay, now) };
}
