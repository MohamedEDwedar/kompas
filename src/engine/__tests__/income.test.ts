import { cycleFor } from '../cycle';
import { cycleQuantities } from '../budget';
import { fourWeeklyOccurrences, incomeMonthlyCents } from '../income';
import { inputs } from '@/test-utils/cycleInputs';

// U3: a real "every 4 weeks" income. Every 28-day occurrence inside a cycle counts; a year holds 13 of them.
const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00')); // 2026-08-24 .. 2026-09-23

test('counts every 28-day occurrence from the anchor that falls inside the cycle', () => {
  expect(cycle.start).toBe('2026-08-24');
  expect(fourWeeklyOccurrences('2026-08-25', cycle.start, cycle.end)).toBe(2); // 25 Aug, 22 Sep
  expect(fourWeeklyOccurrences('2026-08-27', cycle.start, cycle.end)).toBe(1); // 27 Aug, next 24 Sep is past the end
  expect(fourWeeklyOccurrences('2026-01-01', cycle.start, cycle.end)).toBe(1); // 10 Sep, counted forward from a past anchor
  expect(fourWeeklyOccurrences('2026-10-08', cycle.start, cycle.end)).toBe(1); // 10 Sep, counted back from a future anchor
});

test('the monthly figure of a 4-weekly amount is amount x 13 / 12; the others are as stored', () => {
  expect(incomeMonthlyCents('fourweekly', 240000)).toBe(260000);
  expect(incomeMonthlyCents('monthly', 240000)).toBe(240000);
  expect(incomeMonthlyCents('yearly', 240000)).toBe(20000);
  expect(incomeMonthlyCents('once', 240000)).toBe(0);
});

test('the cycle expects one payment or two of a 4-weekly income, by its anchor', () => {
  const only = (anchorDate: string) => cycleQuantities({ ...inputs, cycle, incomes: [{ id: 1, amountCents: 100000, cadence: 'fourweekly', anchorDate, dayOfMonth: null, month: null, isPrimary: true }] }).incomeExpectedCents;
  expect(only('2026-08-25')).toBe(200000);
  expect(only('2026-08-27')).toBe(100000);
});
