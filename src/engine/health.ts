// Phase 8 (phone spec §11.8): the financial health of one closed cycle as four numbers — no composite score.
// Ratios in basis points and the buffer in hundredths of a month, so they store as integers; nothing to divide by
// gives 0, never NaN.
export interface HealthInputs { incomeReceivedCents: number; savingsTransfersCents: number; savingsBalanceCents: number; fixedDueCents: number; medianVariableCents: number; discretionaryCents: number }
export interface HealthRow { savingsRateBps: number; bufferMonthsX100: number; fixedRatioBps: number; discretionaryRatioBps: number }

const ratio = (a: number, b: number, scale: number) => (b > 0 ? Math.round((a / b) * scale) : 0);

export function healthFor(i: HealthInputs): HealthRow {
  return {
    savingsRateBps: ratio(i.savingsTransfersCents, i.incomeReceivedCents, 10000),
    bufferMonthsX100: ratio(i.savingsBalanceCents, i.fixedDueCents + i.medianVariableCents, 100),
    fixedRatioBps: ratio(i.fixedDueCents, i.incomeReceivedCents, 10000),
    discretionaryRatioBps: ratio(i.discretionaryCents, i.incomeReceivedCents, 10000),
  };
}

/** The last value against the mean of the three before it; within ±5 % of that mean is flat. */
export function healthTrend(series: number[]): 'up' | 'flat' | 'down' {
  if (series.length < 2) return 'flat';
  const last = series[series.length - 1];
  const prev = series.slice(-4, -1);
  const mean = prev.reduce((a, x) => a + x, 0) / prev.length;
  const band = Math.abs(mean) * 0.05;
  if (last > mean + band) return 'up';
  if (last < mean - band) return 'down';
  return 'flat';
}
