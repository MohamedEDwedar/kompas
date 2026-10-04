import { HABIT_CATEGORIES } from './categorySets';
// ponytail: rank by total, after the "small, frequent" filter (median ticket < threshold, ≥ 3 visits)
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
  meta?: string;
}

export function rankLeaks(items: LeakInput[]): LeakInput[] {
  return [...items].sort((a, b) => b.totalCents - a.totalCents);
}

export const RECEIPT_KINDS_ID = 'receipt-kinds';

// The receipt-kinds line is groceries already counted in the supermarket merchants' totals: shown, not added again.
export function leaksTotal(items: LeakInput[]): number {
  return items.reduce((sum, item) => sum + (item.key === RECEIPT_KINDS_ID ? 0 : item.totalCents), 0);
}

// ---- Phase 3 (F18, phone spec §11.10): leaks detected from one cycle's rows ---------------------------
export interface MerchantStat { merchantKey: string; label: string; categoryKey: string; count: number; totalCents: number; medianCents: number }
export interface KindTotal { kind: 'snack' | 'drink' | 'alcohol' | 'ready_meal'; totalCents: number; receipts: number }
export interface Leak {
  id: string;
  label: string;
  kind: 'merchant' | 'receipt-kinds';
  totalCents: number;
  meta: { count: number; medianCents: number } | { receipts: number; shareOfGroceriesBps: number };
}

// The rule's two numbers: the Leaks screen's explanation line reads them, so copy and rule have one source.
export const SMALL_TREAT_CENTS = 1500;
export const MIN_LEAK_VISITS = 6;

// A merchant is a leak when it is frequent and small (≥ 6 times, median ≤ € 15) or a habit category seen
// ≥ 3 times; snacks, drinks, alcohol and ready meals on receipts together make one leak. Top 5 by total.
export function leaks(merchants: MerchantStat[], kinds: KindTotal[], groceriesCents: number): Leak[] {
  const out: Leak[] = merchants
    .filter((m) => (m.count >= MIN_LEAK_VISITS && m.medianCents <= SMALL_TREAT_CENTS) || (m.count >= 3 && HABIT_CATEGORIES.has(m.categoryKey)))
    .map((m) => ({ id: m.merchantKey, label: m.label, kind: 'merchant', totalCents: m.totalCents, meta: { count: m.count, medianCents: m.medianCents } }));
  const kindCents = kinds.reduce((a, k) => a + k.totalCents, 0);
  if (kindCents > 0) {
    out.push({ id: RECEIPT_KINDS_ID, label: 'receipt-kinds', kind: 'receipt-kinds', totalCents: kindCents, meta: { receipts: Math.max(...kinds.map((k) => k.receipts)), shareOfGroceriesBps: groceriesCents > 0 ? Math.round((kindCents / groceriesCents) * 10000) : 0 } });
  }
  return out.sort((a, b) => b.totalCents - a.totalCents).slice(0, 5);
}

// One leak's total per cycle, oldest first; 0 where it did not show up.
export function leakSeries(byCycle: { cycleStart: string; leaks: (Pick<Leak, 'id' | 'totalCents'> & Partial<Leak>)[] }[], id: string): number[] {
  return [...byCycle].sort((a, b) => a.cycleStart.localeCompare(b.cycleStart)).slice(-6).map((c) => c.leaks.find((l) => l.id === id)?.totalCents ?? 0);
}
