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

// The next calendar date landing on `dueDay`, on or after `now` (this month if not yet passed, else
// next month) — a pending purchase's "next instalment" date (Task 9), same idea as commitments.ts's
// occurrenceInCycle but relative to the clock rather than a cycle window.
export function nextMonthlyOccurrence(dueDay: number, now: Date): string {
  const y = now.getFullYear();
  const m = now.getMonth();
  return now.getDate() <= dueDay ? toIso(new Date(y, m, dueDay)) : toIso(new Date(y, m + 1, dueDay));
}

// The Europe/Amsterdam calendar day ('YYYY-MM-DD') of an instant — the same zone formatTime shows
// the time in, so "is this today" and the clock time it prints can never disagree.
const AMS_DAY = new Intl.DateTimeFormat('nl-NL', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Amsterdam' });
export function amsterdamDay(d: Date): string {
  const parts = Object.fromEntries(AMS_DAY.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
