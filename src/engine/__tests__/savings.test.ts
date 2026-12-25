import { cycleForDay } from '../cycle';
import { savingPlan, type AffordPeriod } from '../afford';
import { plannedInCents, plannedSavedCents, savedBeforeCents, stillHereCents, type PlannedSaving } from '../savings';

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

test('cut short, the periods that are over keep their part', () => {
  const cut = { ...ROME, deadline: '2026-12-23' };
  expect(['2026-10-24', '2026-11-24', '2026-12-24', '2027-01-24'].map((d) => plannedInCents(cut, P(d)))).toEqual([33400, 33400, 0, 0]);
});

test('what was put aside is on the account, but for what the owner moved to savings beyond the other goals', () => {
  const end = P('2026-12-24').end; // three parts of 334: 1.002; the Buffer takes 100 a period beside it
  const moved = (cents: number) => stillHereCents([ROME], 10000, cents, end);
  expect([0, 30000, 63400, 130200, 200000].map(moved)).toEqual([100200, 100200, 66800, 0, 0]);
  expect(moved(-50000)).toBe(100200); // money that came back from savings
  expect(stillHereCents([ROME], 0, 0, P(TODAY).end)).toBe(0); // it has not begun
  expect(stillHereCents([], 10000, 50000, end)).toBe(0);
});
const TODAY = '2026-10-14';

test('for any payday and any plan: the parts are the plan\'s own, and together the price', () => {
  for (const payday of [1, 2, 15, 24, 28, 30, 31]) {
    for (const cents of [100, 33333, 200000, 487654, 1234567]) {
      const later: AffordPeriod[] = [];
      let c = P('2026-10-14', payday);
      for (let k = 0; k < 12; k++) {
        c = cycleForDay(payday, next(c.end));
        later.push({ start: c.start, end: c.end, days: c.days, leftCents: 250000, ordinaryPerDayCents: 8000, takenOff: [] });
      }
      const plan = savingPlan(cents, later, payday)!;
      const g = { startsOn: plan.startsOn, deadline: plan.readyOn, monthlyCents: plan.perPeriodCents, targetCents: cents };
      const parts = later.map((p) => plannedInCents(g, p));
      expect([payday, cents, parts.slice(0, plan.periods)]).toEqual([payday, cents, Array.from({ length: plan.periods }, (_, k) => (k === plan.periods - 1 ? plan.lastCents : plan.perPeriodCents))]);
      expect(parts.slice(plan.periods).every((x) => x === 0)).toBe(true);
      later.forEach((p, k) => expect(plannedSavedCents(g, p.end)).toBe(parts.slice(0, k + 1).reduce((a, b) => a + b, 0)));
    }
  }
});
const next = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
