export function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return toIso(new Date(y, m - 1, d + n));
}
// Whole calendar days between two 'YYYY-MM-DD' strings (positive when `bIso` is later).
export function daysBetween(aIso: string, bIso: string): number {
  return Math.round((Date.parse(bIso) - Date.parse(aIso)) / 86_400_000);
}

// 'YYYY-MM-DD' of `day` in month `m` (1-12, any overflow rolls the year), the day clamped to the month's end
// (a due day of 31 in September is the 30th). The one monthly-occurrence rule every caller shares.
export function monthlyOn(y: number, m: number, day: number): string {
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${first.getUTCFullYear()}-${p(first.getUTCMonth() + 1)}-${p(Math.min(Math.max(day, 1), last))}`;
}

// The Amsterdam day `months` calendar months before `now` (the day clamped to the month's end).
export function monthsAgo(now: Date, months: number): string {
  const [y, m, d] = amsterdamDay(now).split('-').map(Number);
  return monthlyOn(y, m - months, d);
}

// The next calendar date landing on `dueDay`, on or after `now`'s Amsterdam day (this month if not yet passed,
// else next month), the day clamped to the month's end.
export function nextMonthlyOccurrence(dueDay: number, now: Date): string {
  const today = amsterdamDay(now);
  const [y, m] = today.split('-').map(Number);
  const here = monthlyOn(y, m, dueDay);
  return here >= today ? here : monthlyOn(y, m + 1, dueDay);
}

// The Europe/Amsterdam calendar day ('YYYY-MM-DD') of an instant — the same zone formatTime shows
// the time in, so "is this today" and the clock time it prints can never disagree.
const AMS_DAY = new Intl.DateTimeFormat('nl-NL', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Amsterdam' });
export function amsterdamDay(d: Date): string {
  const parts = Object.fromEntries(AMS_DAY.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// The instant (UTC ISO, toISOString's shape) at which the Amsterdam day `day` begins.
export function amsterdamStartOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const winter = Date.UTC(y, m - 1, d) - 3_600_000; // 23:00Z the evening before = 00:00 at UTC+1
  const t = amsterdamDay(new Date(winter - 3_600_000)) === day ? winter - 3_600_000 : winter; // summer (UTC+2): the day began an hour earlier
  return new Date(t).toISOString();
}

// A [from, to) window of UTC timestamps covering the Amsterdam days `first`..`last`: how a UTC timestamp column
// (cash_log.spent_at, wishlist.decided_at) is compared with a cycle's days.
export function amsterdamWindow(first: string, last: string): { from: string; to: string } {
  return { from: amsterdamStartOf(first), to: amsterdamStartOf(addDays(last, 1)) };
}

// The Amsterdam year and month (1-12) of an instant: "what month is it now".
export function amsterdamYearMonth(now: Date): [number, number] {
  const [y, m] = amsterdamDay(now).split('-').map(Number);
  return [y, m];
}

// The first of calendar month `m` (1-12): this year when it is later than the current Amsterdam month (or, with
// `orThisMonth`, is the current month), else next year.
export function nextFirstOfMonth(m: number, now: Date, orThisMonth = false): string {
  const [y, cur] = amsterdamYearMonth(now);
  return monthlyOn(m > cur || (orThisMonth && m === cur) ? y : y + 1, m, 1);
}

/** The day a bank consent ends: an instant's Amsterdam day; a date (or text no date can be read from) as stored. */
export const consentDay = (validUntil: string): string => (validUntil.length === 10 || Number.isNaN(Date.parse(validUntil)) ? validUntil.slice(0, 10) : amsterdamDay(new Date(validUntil)));
