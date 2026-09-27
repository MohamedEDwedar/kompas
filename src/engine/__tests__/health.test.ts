import { healthFor, healthTrend } from '../health';

// Phase 8 Task 7 (phone spec §11.8): four numbers per closed cycle, no composite score.
test('the demo\'s last cycle: 6 %, 0,4 months, 75 %, 18 %', () => {
  expect(healthFor({ incomeReceivedCents: 245000, savingsTransfersCents: 14700, savingsBalanceCents: 96000, fixedDueCents: 183000, medianVariableCents: 57000, discretionaryCents: 44100 }))
    .toEqual({ savingsRateBps: 600, bufferMonthsX100: 40, fixedRatioBps: 7469, discretionaryRatioBps: 1800 });
});

test('zero income or zero costs give zeros, not NaN or Infinity', () => {
  expect(healthFor({ incomeReceivedCents: 0, savingsTransfersCents: 500, savingsBalanceCents: 1000, fixedDueCents: 0, medianVariableCents: 0, discretionaryCents: 100 })).toEqual({ savingsRateBps: 0, bufferMonthsX100: 0, fixedRatioBps: 0, discretionaryRatioBps: 0 });
});

test('trend: the last value against the mean of the three before it, with a 5 % band', () => {
  expect(healthTrend([2, 3, 3, 4, 5, 6])).toBe('up');
  expect(healthTrend([75, 75, 75, 75])).toBe('flat');
  expect(healthTrend([24, 22, 20, 18])).toBe('down');
  expect(healthTrend([100, 100, 100, 104])).toBe('flat');
  expect(healthTrend([5])).toBe('flat');
  expect(healthTrend([0, 0, 0, 0])).toBe('flat');
  expect(healthTrend([0, 0, 0, 10])).toBe('up');
});
