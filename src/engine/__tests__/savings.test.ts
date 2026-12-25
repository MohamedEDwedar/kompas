import { addDays } from '@/lib/dateMath';
import { cycleForDay } from '../cycle';
import { savingPlan, type AffordPeriod } from '../afford';
import { movedForPlansCents, plannedInCents, plannedSavedCents, savedBeforeCents, stillHerePerPlan, type PlannedSaving } from '../savings';

// Rome: 2.000 in five times 334 and once 330, from 24 October to 24 March.
const ROME: PlannedSaving = { startsOn: '2026-10-24', deadline: '2027-03-24', monthlyCents: 33400, targetCents: 200000 };
const P = (day: string, payday = 24, salary: string[] = []) => cycleForDay(payday, day, salary);

test('every period takes its part, the last one what is missing, and the ones around them nothing', () => {
  const days = ['2026-10-14', '2026-10-24', '2026-11-30', '2026-12-24', '2027-01-24', '2027-02-24', '2027-03-24', '2027-04-24'];
  expect(days.map((d) => plannedInCents(ROME, P(d)))).toEqual([0, 33400, 33400, 33400, 33400, 33400, 33000, 0]);
  expect(days.map((d) => plannedSavedCents(ROME, P(d).end))).toEqual([0, 33400, 66800, 100200, 133600, 167000, 200000, 200000]);
  expect(days.map((d) => savedBeforeCents(ROME, P(d)))).toEqual([0, 0, 33400, 66800, 100200, 133600, 167000, 200000]);
});

test('a salary that comes some days early brings its part with it', () => {
  const early = P('2026-12-22', 24, ['2026-12-22']);
  expect([early.start, plannedInCents(ROME, early), plannedSavedCents(ROME, early.end)]).toEqual(['2026-12-22', 33400, 100200]);
  const before = P('2026-12-21', 24, ['2026-12-22']);
  expect([before.end, plannedInCents(ROME, before)]).toEqual(['2026-12-21', 33400]);
});

test('payday 1 and a salary across the end of the month: a part is a payday, not a month (C-55)', () => {
  // 334, 334 and 332 on 1 August, 1 September and 1 October. The salary of Sunday 1 November comes on Friday 30 October, so October ends on the 29th.
  const bike = { startsOn: '2026-08-01', deadline: '2026-10-01', monthlyCents: 33400, targetCents: 100000 };
  const october = P('2026-10-15', 1, ['2026-10-30']), november = P('2026-10-30', 1, ['2026-10-30']);
  expect([october.end, savedBeforeCents(bike, october), plannedInCents(bike, october), plannedSavedCents(bike, october.end)]).toEqual(['2026-10-29', 66800, 33200, 100000]);
  expect([november.start, plannedInCents(bike, november)]).toEqual(['2026-10-30', 0]);
});

test('cut short, the periods that are over keep their part', () => {
  const cut = { ...ROME, deadline: '2026-12-23' };
  expect(['2026-10-24', '2026-11-24', '2026-12-24', '2027-01-24'].map((d) => plannedInCents(cut, P(d)))).toEqual([33400, 33400, 0, 0]);
});

describe('what was put aside is on the account, but for what the owner moved to savings beyond the other goals', () => {
  const end = P('2026-12-24').end; // three parts of 334: 1.002; the Buffer takes 100 a period beside it
  const here = (sinceCents: number, periodCents: number, plans = [ROME]) => stillHerePerPlan(plans, movedForPlansCents(plans, { sinceCents, periodCents, goalsCents: 10000 }, end), end);
  test('this period has moved its 100: of all that was moved 300 is the Buffer\'s', () => {
    expect([10000, 30000, 63400, 130200, 200000].map((cents) => here(cents, 10000))).toEqual([[100200], [100200], [66800], [0], [0]]);
  });
  test('this period has not: its 100 still comes off by itself, so only what was moved for the Buffer is the Buffer\'s', () => {
    expect(here(20000, 0)).toEqual([100200]); // the 200 of the two periods before
    expect(here(53400, 0)).toEqual([66800]); // and one part of Rome: 1.002 + 300 were asked, 534 moved, 100 is still to be moved: 668
    expect(here(57400, 4000)).toEqual([66800]); // 40 of this one: 60 is still to be moved
    expect(here(63400, 43400)).toEqual([66800]); // all of the 434 of this one, on top of the 200 of before
  });
  test('money that came back, a plan that has not begun, no plan', () => {
    expect(here(-50000, 0)).toEqual([100200]);
    expect(stillHerePerPlan([ROME], movedForPlansCents([ROME], { sinceCents: 0, periodCents: 5000, goalsCents: 10000 }, P(TODAY).end), P(TODAY).end)).toEqual([0]);
    expect(here(50000, 10000, [])).toEqual([]);
  });
});

test('several plans, and money that went to savings: it is of the plan that is ready last, so the first is on the account (C-57)', () => {
  const end = P('2026-12-24').end, lamp = { startsOn: '2026-11-24', deadline: '2027-01-24', monthlyCents: 10000, targetCents: 30000 }; // 1.002 and 200
  const here = (cents: number, plans = [ROME, lamp]) => stillHerePerPlan(plans, cents, end);
  expect(here(0)).toEqual([100200, 20000]);
  expect(here(30000)).toEqual([70200, 20000]);
  expect(here(110200)).toEqual([0, 10000]);
  expect(here(999999)).toEqual([0, 0]);
  expect(here(30000, [lamp, ROME])).toEqual([20000, 70200]);
  // Two that are ready on the same day: of the later one in the list. `last`: the plan of the thing that is asked about, whose money comes back first.
  const twin = { ...ROME };
  expect(here(100200, [ROME, twin])).toEqual([100200, 0]);
  expect(stillHerePerPlan([ROME, twin], 100200, end, twin)).toEqual([0, 100200]);
  expect(stillHerePerPlan([ROME, lamp], 20000, end, ROME)).toEqual([100200, 0]);
});
const TODAY = '2026-10-14';

test('for any payday and any plan: the parts are the plan\'s own, and together the price', () => {
  for (const payday of [1, 2, 3, 15, 24, 28, 30, 31]) {
    for (const cents of [100, 33333, 200000, 487654, 1234567]) {
      const later: AffordPeriod[] = [];
      let c = P('2026-10-14', payday);
      for (let k = 0; k < 12; k++) {
        c = cycleForDay(payday, addDays(c.end, 1));
        later.push({ start: c.start, end: c.end, days: c.days, leftCents: 250000, ordinaryPerDayCents: 8000, takenOff: [] });
      }
      const plan = savingPlan(cents, later, payday)!;
      const g = { startsOn: plan.startsOn, deadline: plan.readyOn, monthlyCents: plan.perPeriodCents, targetCents: cents };
      // The salaries on their day, all of them early, and early or not by turns: the plan was made with the paydays themselves.
      for (const early of [() => 0, () => 1, () => 2, () => 3, (k: number) => (k % 2) * 3, (k: number) => ((k + 1) % 2) * 3]) {
        const paid = later.map((p, k) => addDays(p.start, -early(k))), last = later[later.length - 1].end;
        const real = paid.map((start, k) => ({ start, end: k + 1 < paid.length ? addDays(paid[k + 1], -1) : last }));
        real.slice(0, -1).forEach((p) => expect(P(p.start, payday, paid)).toMatchObject(p));
        const parts = real.map((p) => plannedInCents(g, p));
        expect([payday, cents, parts.slice(0, plan.periods)]).toEqual([payday, cents, Array.from({ length: plan.periods }, (_, k) => (k === plan.periods - 1 ? plan.lastCents : plan.perPeriodCents))]);
        expect(parts.slice(plan.periods).every((x) => x === 0)).toBe(true);
        real.forEach((p, k) => expect(plannedSavedCents(g, p.end)).toBe(parts.slice(0, k + 1).reduce((a, b) => a + b, 0)));
      }
    }
  }
});
