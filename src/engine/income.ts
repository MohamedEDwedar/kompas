// A 4-weekly income (U3): paid every 28 days from a known payment date, so a year holds 13 payments, not 12.
const DAY = 86_400_000;
const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
};

/** How many 28-day payments from `anchor` (any payment date, before or after) fall in start..end inclusive. */
export function fourWeeklyOccurrences(anchor: string, start: string, end: string): number {
  const a = dayNumber(anchor);
  const [s, e] = [dayNumber(start), dayNumber(end)];
  const first = a + Math.ceil((s - a) / 28) * 28; // the first payment on or after the start
  return first > e ? 0 : Math.floor((e - first) / 28) + 1;
}

/** What one payment of this cadence is worth per month (once-off incomes are not expected). */
export function incomeMonthlyCents(cadence: 'monthly' | 'fourweekly' | 'yearly' | 'once' | 'quarterly', amountCents: number): number {
  if (cadence === 'fourweekly') return Math.round((amountCents * 13) / 12);
  if (cadence === 'yearly') return Math.round(amountCents / 12);
  return cadence === 'monthly' ? amountCents : 0;
}
