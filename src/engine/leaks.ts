// ponytail: rank by total; Phase 3 adds the "small, frequent" filter (median ticket < threshold, ≥ 3 visits)
export interface LeakInput {
  key: string;
  name: string;
  visits: number;
  medianCents: number;
  totalCents: number;
  series: number[];
  // The literal Dutch per-row meta line (prototype/parts/7-js.html LEAKS): each row's unit word differs
  // ("bezoeken"/"bestellingen"/"bonnen · % van boodschappen"/"×") — no formula over visits/medianCents
  // reproduces all five, so the source text is carried as-is and only tr()'d for display (task-5-fix1.md
  // ruling R4). Demo-only (task-5-fix2.md ruling W4) — a real leak has no such literal and useLeaks.ts
  // composes a generic "N bezoeken · mediaan €" line from visits/medianCents instead.
  metaNl?: string;
}

export function rankLeaks(items: LeakInput[]): LeakInput[] {
  return [...items].sort((a, b) => b.totalCents - a.totalCents);
}

export function leaksTotal(items: LeakInput[]): number {
  return items.reduce((sum, item) => sum + item.totalCents, 0);
}
