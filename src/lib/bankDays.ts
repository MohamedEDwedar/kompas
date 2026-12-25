import { addDays } from './dateMath';

/** Easter Sunday of a year (the Gregorian rule, Meeus). */
export function easterOf(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

/** The days in the year on which the banks of the euro book no transfers, besides the weekends, Good Friday and Easter Monday. */
const CLOSED = new Set(['01-01', '05-01', '12-25', '12-26']);
const isClosed = (day: string): boolean => {
  const weekday = new Date(day).getUTCDay(), easter = easterOf(Number(day.slice(0, 4)));
  return weekday === 0 || weekday === 6 || CLOSED.has(day.slice(5)) || day === addDays(easter, -2) || day === addDays(easter, 1);
};

/** The first day from `day` on, itself included, on which the bank books what was due on it. */
export function bookedOn(day: string): string {
  let d = day;
  while (isClosed(d)) d = addDays(d, 1);
  return d;
}
