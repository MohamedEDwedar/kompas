import { toIso } from '@/lib/dateMath';

/** The next instalment of a liability: this month's due day if not past, else next month's (a due day past
 *  the month's end falls on its last day). Null until both the amount and the day are known. */
export function nextInstalment(l: { instalmentCents: number | null; dueDay: number | null }, now: Date): { amountCents: number; date: string } | null {
  if (l.instalmentCents == null || l.dueDay == null) return null;
  const on = (y: number, m: number) => new Date(y, m, Math.min(l.dueDay!, new Date(y, m + 1, 0).getDate()));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const here = on(now.getFullYear(), now.getMonth());
  return { amountCents: l.instalmentCents, date: toIso(here >= today ? here : on(now.getFullYear(), now.getMonth() + 1)) };
}
