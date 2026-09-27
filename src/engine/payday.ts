import { daysBetween } from '@/lib/dateMath';

// Phase 6b Task 7 (phone spec §15.2, pay-yourself-first): Today's payday banner. It shows from the day the salary
// is booked until the goal's monthly amount has moved, for at most 3 days (then savings_not_moved takes over in
// the inbox), unless dismissed ("Gedaan") in this cycle. Pure.
export const SAVE_WINDOW_DAYS = 3;

export function paydayNudge(i: {
  today: string;
  cycleStart: string;
  salaryDate: string | null; // the primary income's credit in this cycle
  goal: { label: string; monthlyCents: number } | null;
  movedCents: number; // to own savings accounts this cycle
  dismissedFor: string | null; // the cycle start "Gedaan" was pressed in
  payday: number | null;
}): { cents: number; goal: string; standingDay: number | null } | null {
  if (!i.salaryDate || i.salaryDate < i.cycleStart || !i.goal || i.goal.monthlyCents <= 0) return null;
  if (i.dismissedFor === i.cycleStart || daysBetween(i.salaryDate, i.today) > SAVE_WINDOW_DAYS) return null;
  const left = i.goal.monthlyCents - i.movedCents;
  if (left <= 0) return null;
  // The standing order runs the day after payday (the prototype: payday the 24th → "op de 25e").
  return { cents: left, goal: i.goal.label, standingDay: i.payday == null ? null : (i.payday % 31) + 1 };
}
