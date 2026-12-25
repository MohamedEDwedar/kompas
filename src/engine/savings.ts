
// Clarity C7 (P-5): the goal of a saving plan ("Save € 334 a period from 24 Sep and you have it on 24 Feb"). Pure, integer cents. Left to spend takes each part
// off in its own period, once; what was put aside before pays for the thing, so the period in which it is bought only has the rest to pay.

/** `monthlyCents` on every payday from `startsOn` to `deadline`; the last time what is then missing of `targetCents`. */
export interface PlannedSaving { startsOn: string; deadline: string; monthlyCents: number; targetCents: number }
interface Period { start: string; end: string }

/** What the plan has put aside by the end of the period that ends on `periodEnd`, that period's own part included: Left to spend took it off when the period began. */
export const plannedSavedCents = (_g: PlannedSaving, _periodEnd: string): number => 0;

/** What the periods before this one put aside. */
export const savedBeforeCents = (_g: PlannedSaving, _period: Period): number => 0;

/** What the plan takes off this period. The four readers of Left to spend have the same in SQL (data/repos/goals.ts, savingsIn). */
export const plannedInCents = (_g: PlannedSaving, _period: Period): number => 0;
