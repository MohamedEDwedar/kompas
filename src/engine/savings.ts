import { addDays } from '@/lib/dateMath';

// Clarity C7 (P-5): the goal of a saving plan ("Save € 334 a period from 24 Sep and you have it on 24 Feb"). Pure, integer cents. Left to spend takes each part
// off in its own period, once; what was put aside before pays for the thing, so the period in which it is bought only has the rest to pay.

/** `monthlyCents` on every payday from `startsOn` to `deadline`; the last time what is then missing of `targetCents`. */
export interface PlannedSaving { startsOn: string; deadline: string; monthlyCents: number; targetCents: number }
interface Period { start: string; end: string }

const month = (day: string): number => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
// How many parts have come by the end of a period: the payday after it brings the first that has not. By the month, for a salary can come some days early.
const parts = (g: PlannedSaving, periodEnd: string): number => month(addDays(periodEnd, 1)) - month(g.startsOn);
const within = (cents: number, max: number): number => Math.min(max, Math.max(0, cents));

/** What the plan has put aside by the end of the period that ends on `periodEnd`, that period's own part included: Left to spend took it off when the period began. */
export const plannedSavedCents = (g: PlannedSaving, periodEnd: string): number => within(parts(g, periodEnd) * g.monthlyCents, g.targetCents);

/** What the periods before this one put aside. */
export const savedBeforeCents = (g: PlannedSaving, period: Period): number => within((parts(g, period.end) - 1) * g.monthlyCents, g.targetCents);

/** Of what the owner moved to savings since the first running plan began (`movedCents`), what is beyond the other goals, which take `monthlyCents` a period: the plans' own. */
export const movedForPlansCents = (plans: readonly PlannedSaving[], monthlyCents: number, movedCents: number, periodEnd: string): number =>
  Math.max(0, movedCents - monthlyCents * Math.max(0, ...plans.map((p) => parts(p, periodEnd))));

/** What the running plans have put aside by `periodEnd` and is still on the accounts, so not there for another thing: all of it, but for what was moved to savings. */
export function stillHereCents(plans: readonly PlannedSaving[], monthlyCents: number, movedCents: number, periodEnd: string): number {
  const saved = plans.reduce((sum, p) => sum + plannedSavedCents(p, periodEnd), 0);
  return within(saved - movedForPlansCents(plans, monthlyCents, movedCents, periodEnd), saved);
}

/** What the plan takes off this period. The four readers of Left to spend have the same in SQL (data/repos/goals.ts, savingsIn). */
export const plannedInCents = (g: PlannedSaving, period: Period): number =>
  (g.startsOn > period.end || g.deadline < period.start ? 0 : within(g.targetCents - savedBeforeCents(g, period), g.monthlyCents));

export const stillHerePerPlan = (plans: readonly PlannedSaving[], _monthlyCents: number, _movedCents: number, _periodEnd: string, _last?: PlannedSaving): number[] => plans.map(() => 0);
