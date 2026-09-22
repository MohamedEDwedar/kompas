// ponytail: rank by total; Phase 3 adds the "small, frequent" filter (median ticket < threshold, ≥ 3 visits)
export interface LeakInput {
  key: string;
  name: string;
  visits: number;
  medianCents: number;
  totalCents: number;
  series: number[];
}

export function rankLeaks(items: LeakInput[]): LeakInput[] {
  return [...items].sort((a, b) => b.totalCents - a.totalCents);
}

export function leaksTotal(items: LeakInput[]): number {
  return items.reduce((sum, item) => sum + item.totalCents, 0);
}
