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

export const stillHereCents = (_plans: readonly PlannedSaving[], _monthlyCents: number, _movedCents: number, _periodEnd: string): number => 0;

/** What the plan takes off this period. The four readers of Left to spend have the same in SQL (data/repos/goals.ts, savingsIn). */
export const plannedInCents = (g: PlannedSaving, period: Period): number =>
  (g.startsOn > period.end || g.deadline < period.start ? 0 : within(g.targetCents - savedBeforeCents(g, period), g.monthlyCents));
