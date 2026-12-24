import { HABIT_CATEGORIES } from './categorySets';
// ponytail: rank by total, after the "small, frequent" filter (median ticket < threshold, ≥ 3 visits)
export interface LeakInput {
  key: string;
  // A shop's category: one filed under two is a leak in each, a row of its own (leakId).
  categoryKey?: string;
  name: string;
  visits: number;
  medianCents: number;
  totalCents: number;
  series: number[];
  // Which row text applies: a shop (visits, usual amount) or the receipt kinds (visits = receipts). Unset = merchant.
  kind?: 'merchant' | 'receipt-kinds';
}

export function rankLeaks(items: LeakInput[]): LeakInput[] {
  return [...items].sort((a, b) => b.totalCents - a.totalCents);
}

export const RECEIPT_KINDS_ID = 'receipt-kinds';

/** One leak's own id: the shop's key, with its category. */
export const leakId = (l: Pick<LeakInput, 'key' | 'categoryKey'>): string => (l.categoryKey ? `${l.key}:${l.categoryKey}` : l.key);


// ---- Phase 3 (F18, phone spec §11.10): leaks detected from one cycle's rows ---------------------------
export interface MerchantStat { merchantKey: string; label: string; categoryKey: string; count: number; totalCents: number; medianCents: number }
export interface KindTotal { kind: 'snack' | 'drink' | 'alcohol' | 'ready_meal'; totalCents: number; receipts: number }
export interface Leak {
  id: string;
  categoryKey?: string;
  label: string;
  kind: 'merchant' | 'receipt-kinds';
  totalCents: number;
  meta: { count: number; medianCents: number } | { receipts: number; shareOfGroceriesBps: number };
}

// The rule's numbers: the Leaks screen's explanation line reads them, so copy and rule have one source.
export const SMALL_TREAT_CENTS = 1500;
export const MIN_LEAK_VISITS = 6;
export const MIN_HABIT_VISITS = 3;

// A merchant is a leak when it is frequent and small (≥ 6 times, median ≤ € 15) or a habit category seen
// ≥ 3 times; snacks, drinks, alcohol and ready meals on receipts together make one leak. Top 5 by total.
export function leaks(merchants: MerchantStat[], kinds: KindTotal[], groceriesCents: number): Leak[] {
  const out: Leak[] = merchants
    .filter((m) => (m.count >= MIN_LEAK_VISITS && m.medianCents <= SMALL_TREAT_CENTS) || (m.count >= MIN_HABIT_VISITS && HABIT_CATEGORIES.has(m.categoryKey)))
    .map((m) => ({ id: m.merchantKey, categoryKey: m.categoryKey, label: m.label, kind: 'merchant', totalCents: m.totalCents, meta: { count: m.count, medianCents: m.medianCents } }));
  const kindCents = kinds.reduce((a, k) => a + k.totalCents, 0);
  if (kindCents > 0) {
    out.push({ id: RECEIPT_KINDS_ID, label: 'receipt-kinds', kind: 'receipt-kinds', totalCents: kindCents, meta: { receipts: Math.max(...kinds.map((k) => k.receipts)), shareOfGroceriesBps: groceriesCents > 0 ? Math.round((kindCents / groceriesCents) * 10000) : 0 } });
  }
  return out.sort((a, b) => b.totalCents - a.totalCents).slice(0, 5);
}

// One leak's total per cycle, oldest first; 0 where it did not show up.
export function leakSeries(byCycle: { cycleStart: string; leaks: (Pick<Leak, 'id' | 'totalCents'> & Partial<Leak>)[] }[], id: string, categoryKey?: string): number[] {
  return [...byCycle].sort((a, b) => a.cycleStart.localeCompare(b.cycleStart)).slice(-6).map((c) => c.leaks.find((l) => l.id === id && l.categoryKey === categoryKey)?.totalCents ?? 0);
}
