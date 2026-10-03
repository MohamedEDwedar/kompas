import { addDays, toIso } from '@/lib/dateMath';

// A budget cycle runs from one payday to the day before the next (phone spec §11.1). `source` says whether
// it follows the payday or, without one, the calendar month.
export interface Cycle { start: string; end: string; days: number; elapsed: number; left: number; nextPayday: string; source?: 'payday' | 'calendar' }

const DAY = 86_400_000;

export function clampedDate(y: number, m0: number, day: number): Date {
  const last = new Date(y, m0 + 1, 0).getDate();
  return new Date(y, m0, Math.min(day, last));
}
const localDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const diffDays = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / DAY);

// §11.1: a salary credited up to three days before the nominal payday (a weekend or holiday) starts the
// cycle on the day it actually arrived.
function snap(nominal: Date, salaryDates: string[] | undefined): Date {
  if (!salaryDates?.length) return nominal;
  const hit = salaryDates.map(localDate).find((s) => {
    const d = diffDays(nominal, s);
    return d >= 0 && d <= 3;
  });
  return hit ?? nominal;
}

function build(start: Date, next: Date, today: Date, source: 'payday' | 'calendar'): Cycle {
  const days = diffDays(next, start);
  const elapsed = diffDays(today, start) + 1;
  // Days left including today, so elapsed + left overlaps by one (today counted in both).
  const left = days - elapsed + 1;
  return { start: toIso(start), end: addDays(toIso(next), -1), days, elapsed, left, nextPayday: toIso(next), source };
}

// `salaryDates`: booking dates of the credits matched to the main income, for the early-salary snap.
export function cycleFor(payday: number | null, now: Date, salaryDates?: string[]): Cycle {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (payday == null) {
    return build(new Date(today.getFullYear(), today.getMonth(), 1), new Date(today.getFullYear(), today.getMonth() + 1, 1), today, 'calendar');
  }
  let start = snap(clampedDate(today.getFullYear(), today.getMonth(), payday), salaryDates);
  if (start > today) start = snap(clampedDate(today.getFullYear(), today.getMonth() - 1, payday), salaryDates);
  // The next salary may arrive early too: then this cycle ends the day before it.
  const next = snap(clampedDate(start.getFullYear(), start.getMonth() + 1, payday), salaryDates);
  return build(start, next, today, 'payday');
}

// Transactions' Period chip: the days each choice covers (inclusive ISO); 'all' has none.
export type TxPeriod = 'this' | 'last' | 'months3' | 'year' | 'all';
export function periodRange(p: TxPeriod, payday: number | null, now: Date): { from: string; to: string } | null {
  const today = toIso(now);
  if (p === 'all') return null;
  if (p === 'year') return { from: `${now.getFullYear()}-01-01`, to: today };
  if (p === 'months3') return { from: toIso(new Date(now.getFullYear(), now.getMonth() - 3, now.getDate())), to: today };
  const c = cycleFor(payday, now);
  if (p === 'this') return { from: c.start, to: c.end };
  const prev = cycleContaining(payday, addDays(c.start, -1));
  return { from: prev.start, to: prev.end };
}

// The cycle a past date belongs to (closed cycles, compare).
export function cycleContaining(payday: number | null, date: string, salaryDates?: string[]): Cycle {
  const d = localDate(date);
  return cycleFor(payday, new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12), salaryDates);
}
