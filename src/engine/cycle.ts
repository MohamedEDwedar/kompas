import { addDays, toIso } from '@/lib/dateMath';

export interface Cycle { start: string; end: string; days: number; elapsed: number; left: number; nextPayday: string }

export function clampedDate(y: number, m0: number, day: number): Date {
  const last = new Date(y, m0 + 1, 0).getDate();
  return new Date(y, m0, Math.min(day, last));
}

export function cycleFor(payday: number, now: Date): Cycle {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start = clampedDate(today.getFullYear(), today.getMonth(), payday);
  if (start > today) start = clampedDate(today.getFullYear(), today.getMonth() - 1, payday);
  const next = clampedDate(start.getFullYear(), start.getMonth() + 1, payday);
  const days = Math.round((next.getTime() - start.getTime()) / 86_400_000);
  const elapsed = Math.round((today.getTime() - start.getTime()) / 86_400_000) + 1;
  // Days left including today, so elapsed + left overlaps by one (today counted in both).
  const left = days - elapsed + 1;
  return { start: toIso(start), end: addDays(toIso(next), -1), days, elapsed, left, nextPayday: toIso(next) };
}
