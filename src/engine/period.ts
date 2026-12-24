// src/engine/period.ts
import { addDays, daysBetween } from '@/lib/dateMath';
import { cycleContaining, cycleForDay, type Cycle } from './cycle';

// The Money period picker's one decision (spec section 5): which days a figure covers, which days it is compared
// with, and whether the arrows may move. Pure; the readers take a ResolvedPeriod and never look at the clock.
export type PeriodSel = { kind: 'cycle'; offset: number } | { kind: 'range'; from: string; to: string };
export const THIS_PERIOD: PeriodSel = { kind: 'cycle', offset: 0 };

export interface PeriodWindow { start: string; end: string; days: number }
export interface PeriodEnv { payday: number | null; today: string; salaryDates?: string[]; firstBooking: string | null }
export interface ResolvedPeriod {
  sel: PeriodSel;
  window: PeriodWindow;
  prev: PeriodWindow;
  /** What "vs last period" compares with: the previous window, cut to the same number of days while this one is open. */
  compare: PeriodWindow;
  open: boolean;
  canPrev: boolean;
  canNext: boolean;
  /** The history covers all the compared days; false and nothing on a Money page is compared (half a period of history would read as a rise). */
  compares: boolean;
  cycle: Cycle;
  prevCycle: Cycle;
}

const win = (start: string, end: string): PeriodWindow => ({ start, end, days: daysBetween(start, end) + 1 });

// `left` counts as in cycle.ts: days left including today, so today is in both `elapsed` and `left`.
function rangeCycle(w: PeriodWindow, today: string): Cycle {
  const elapsed = Math.min(w.days, Math.max(0, daysBetween(w.start, today) + 1));
  return { start: w.start, end: w.end, days: w.days, elapsed, left: w.days - elapsed + 1, nextPayday: addDays(w.end, 1), source: 'calendar' };
}

function cycleAt(env: PeriodEnv, offset: number): Cycle {
  let c = cycleForDay(env.payday, env.today, env.salaryDates);
  for (let n = 0; n > offset; n--) c = cycleContaining(env.payday, addDays(c.start, -1), env.salaryDates);
  return c;
}

export function resolvePeriod(sel: PeriodSel, env: PeriodEnv): ResolvedPeriod {
  let cycle: Cycle;
  let prevCycle: Cycle;
  let open: boolean;
  let canNext: boolean;
  if (sel.kind === 'cycle') {
    const offset = Math.min(0, sel.offset);
    cycle = cycleAt(env, offset);
    prevCycle = cycleContaining(env.payday, addDays(cycle.start, -1), env.salaryDates);
    open = offset === 0;
    canNext = offset < 0;
  } else {
    const [from, to] = sel.from <= sel.to ? [sel.from, sel.to] : [sel.to, sel.from];
    const w = win(from, to);
    cycle = rangeCycle(w, env.today);
    prevCycle = rangeCycle(win(addDays(from, -w.days), addDays(from, -1)), env.today);
    open = to >= env.today;
    canNext = to < env.today;
  }
  const window = win(cycle.start, cycle.end);
  const prev = win(prevCycle.start, prevCycle.end);
  const elapsed = Math.max(1, daysBetween(window.start, env.today) + 1);
  const compare = open ? win(prev.start, addDays(prev.start, Math.min(elapsed, prev.days) - 1)) : prev;
  const canPrev = env.firstBooking != null && prev.end >= env.firstBooking;
  const compares = env.firstBooking != null && compare.start >= env.firstBooking;
  return { sel, window, prev, compare, open, compares, canPrev, canNext: env.firstBooking != null && canNext, cycle, prevCycle };
}

/**
 * The period a link names (`/money/changed?period=…`): 'current', or a day of the period, its first as the alerts write
 * it. Null for anything else, a day to come and a period before the first booking.
 */
export function periodFromLink(value: string, env: PeriodEnv): PeriodSel | null {
  if (value === 'current') return THIS_PERIOD;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || addDays(value, 0) !== value || value > env.today) return null;
  for (let offset = 0; ; offset--) {
    const p = resolvePeriod({ kind: 'cycle', offset }, env);
    if (p.window.start <= value) return p.sel;
    if (!p.canPrev) return null;
  }
}

/**
 * Two days as a custom range: in order, and never starting after today. `endByToday` for days typed in Sheet/Period,
 * which may not end after today either; a range the arrows stepped forward may.
 */
export function customRange(a: string, b: string, today: string, endByToday = false): PeriodSel {
  const [from, to] = a <= b ? [a, b] : [b, a];
  return { kind: 'range', from: from > today ? today : from, to: endByToday && to > today ? today : to };
}

export function shiftPeriod(sel: PeriodSel, dir: -1 | 1): PeriodSel {
  if (sel.kind === 'cycle') return { kind: 'cycle', offset: Math.min(0, sel.offset + dir) };
  const len = daysBetween(sel.from, sel.to) + 1;
  return { kind: 'range', from: addDays(sel.from, dir * len), to: addDays(sel.to, dir * len) };
}
