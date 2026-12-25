import { addDays, daysBetween } from '@/lib/dateMath';

// Clarity C7 (P-5): the goal of a saving plan ("Save € 334 a period from 24 Sep and you have it on 24 Feb"). Pure, integer cents. Left to spend takes each part
// off in its own period, once; what was put aside before pays for the thing, so the period in which it is bought only has the rest to pay.

/** `monthlyCents` on every payday from `startsOn` to `deadline`; the last time what is then missing of `targetCents`. */
export interface PlannedSaving { startsOn: string; deadline: string; monthlyCents: number; targetCents: number }
interface Period { start: string; end: string }

/** The days of a month, on average: 365,25 / 12. */
export const MONTH_DAYS = 30.4375;
// How many parts have come by the end of a period: the payday after it brings the first that has not. Counted in days, for a salary can come some days early,
// also across the end of the month (C-55). A payday is never half a month off, so the nearest number is the right one.
const parts = (g: PlannedSaving, periodEnd: string): number => Math.round(daysBetween(g.startsOn, addDays(periodEnd, 1)) / MONTH_DAYS);
const within = (cents: number, max: number): number => Math.min(max, Math.max(0, cents));

/** What the plan has put aside by the end of the period that ends on `periodEnd`, that period's own part included: Left to spend took it off when the period began. */
export const plannedSavedCents = (g: PlannedSaving, periodEnd: string): number => within(parts(g, periodEnd) * g.monthlyCents, g.targetCents);

/** What the periods before this one put aside. */
export const savedBeforeCents = (g: PlannedSaving, period: Period): number => within((parts(g, period.end) - 1) * g.monthlyCents, g.targetCents);

/** Of what the owner moved to savings since the first running plan began (`movedCents`), what is beyond the other goals, which take `monthlyCents` a period: the plans' own. */
export const movedForPlansCents = (plans: readonly PlannedSaving[], monthlyCents: number, movedCents: number, periodEnd: string): number =>
  Math.max(0, movedCents - monthlyCents * Math.max(0, ...plans.map((p) => parts(p, periodEnd))));

/**
 * Of each running plan what it has put aside by `periodEnd` and is still on the accounts, so not there for another thing. What was moved to savings is taken from the
 * plan that is ready last first: money that comes back is for the one that is ready now (C-57). `last`: the plan of the thing that is asked about comes after all
 * others. It is paid with what is on the accounts, and what then stays there is, with what is in savings, still all that the others put aside.
 */
export function stillHerePerPlan(plans: readonly PlannedSaving[], monthlyCents: number, movedCents: number, periodEnd: string, last?: PlannedSaving): number[] {
  const here = plans.map((p) => plannedSavedCents(p, periodEnd));
  let moved = movedForPlansCents(plans, monthlyCents, movedCents, periodEnd);
  const order = plans.map((p, k) => ({ p, k })).sort((a, b) => Number(a.p === last) - Number(b.p === last) || (a.p.deadline === b.p.deadline ? b.k - a.k : a.p.deadline < b.p.deadline ? 1 : -1));
  for (const { k } of order) {
    const taken = Math.min(here[k], moved);
    here[k] -= taken;
    moved -= taken;
  }
  return here;
}

/** The same of all running plans together. */
export const stillHereCents = (plans: readonly PlannedSaving[], monthlyCents: number, movedCents: number, periodEnd: string): number =>
  stillHerePerPlan(plans, monthlyCents, movedCents, periodEnd).reduce((sum, cents) => sum + cents, 0);

/** What the plan takes off this period. The four readers of Left to spend have the same in SQL (data/repos/goals.ts, savingsIn). */
export const plannedInCents = (g: PlannedSaving, period: Period): number =>
  (g.startsOn > period.end || g.deadline < period.start ? 0 : within(g.targetCents - savedBeforeCents(g, period), g.monthlyCents));
