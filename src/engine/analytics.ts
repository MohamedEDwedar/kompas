// Category-level analytics (F35) over cycle totals: closed cycles come from their stored summaries, the open
// one from live spend. Subcategory and product levels arrive with Phase 4.
export interface CycleCategoryTotals { start: string; end: string; byKey: Record<string, number> }

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

// Median of up to the last six closed cycles (callers pass closed cycles only); null below two.
export function median6(history: CycleCategoryTotals[], key: string): number | null {
  const last = history.slice(-6).map((c) => c.byKey[key] ?? 0);
  return last.length < 2 ? null : median(last);
}

export function compareCycles(a: CycleCategoryTotals, b: CycleCategoryTotals): { key: string; aCents: number; bCents: number; deltaCents: number }[] {
  const keys = [...new Set([...Object.keys(a.byKey), ...Object.keys(b.byKey)])].sort();
  return keys.map((key) => {
    const aCents = a.byKey[key] ?? 0;
    const bCents = b.byKey[key] ?? 0;
    return { key, aCents, bCents, deltaCents: aCents - bCents };
  });
}

export function movers(current: CycleCategoryTotals, previous: CycleCategoryTotals, limit = 5): { up: { key: string; deltaCents: number }[]; down: { key: string; deltaCents: number }[] } {
  const d = compareCycles(current, previous).map((r) => ({ key: r.key, deltaCents: r.deltaCents }));
  return {
    up: d.filter((r) => r.deltaCents > 0).sort((a, b) => b.deltaCents - a.deltaCents).slice(0, limit),
    down: d.filter((r) => r.deltaCents < 0).sort((a, b) => a.deltaCents - b.deltaCents).slice(0, limit),
  };
}

// Least-squares slope over the last six points, times five (the change across the window), against ±10 %
// of the mean.
export function trend(series: number[]): 'rising' | 'stable' | 'falling' {
  const ys = series.slice(-6);
  const n = ys.length;
  if (n < 2) return 'stable';
  const mean = ys.reduce((a, y) => a + y, 0) / n;
  const xm = (n - 1) / 2;
  const slope = ys.reduce((a, y, x) => a + (x - xm) * (y - mean), 0) / ys.reduce((a, _y, x) => a + (x - xm) ** 2, 0);
  const band = Math.abs(mean) * 0.1;
  const change = slope * 5;
  if (band === 0) return change > 0 ? 'rising' : change < 0 ? 'falling' : 'stable';
  return change > band ? 'rising' : change < -band ? 'falling' : 'stable';
}

// The last n totals of one category, oldest first.
export function sparkline(history: CycleCategoryTotals[], key: string, n = 12): number[] {
  return history.slice(-n).map((c) => c.byKey[key] ?? 0);
}

export function variableTotal(c: CycleCategoryTotals, variableKeys: string[]): number {
  return variableKeys.reduce((a, k) => a + (c.byKey[k] ?? 0), 0);
}
