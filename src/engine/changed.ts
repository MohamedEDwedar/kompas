import type { Riser } from './itemAnalytics';
import { leakId, MIN_LEAK_VISITS, RECEIPT_KINDS_ID, SMALL_TREAT_CENTS, type LeakInput } from './leaks';

// Money → What changed (spec section 5): leaks, rising and compare on one page. Pure: it orders and shapes what the
// readers return; a leak's reason comes from the same thresholds that made it a leak.

// The engine imports nothing from src/data or src/services, so the two row shapes it reads from there are written here;
// `CategoryRow` (repos/money.ts) and `ShopRow` (services/stores/shopTotals.ts) satisfy them structurally.
interface CategoryRow { key: string; label: string; cents: number; deltaCents: number }
interface ShopRow { key: string; name: string; categoryKey: string | null; cents: number; deltaCents: number }

export type LeakReason = 'small-frequent' | 'habit' | 'receipt-kinds';

export function leakReason(l: Pick<LeakInput, 'key' | 'visits' | 'medianCents'>): LeakReason {
  if (l.key === RECEIPT_KINDS_ID) return 'receipt-kinds';
  return l.visits >= MIN_LEAK_VISITS && l.medianCents <= SMALL_TREAT_CENTS ? 'small-frequent' : 'habit';
}

export interface ChangedRow {
  id: string; kind: 'leak' | 'shop' | 'product' | 'category'; key: string; label: string; cents: number; deltaCents: number | null;
  reason?: LeakReason; meta?: { visits: number; medianCents: number }; series?: number[]; categoryKey?: string | null; nameEn?: string | null; nameAr?: string | null;
}
export interface ChangedPage { leaks: ChangedRow[]; rising: ChangedRow[]; compare: ChangedRow[] }

const RISING_EACH = 5;
// Biggest change first; equal changes by label, then key, so the order never depends on the order of arrival.
const byChange = (a: ChangedRow, b: ChangedRow) => Math.abs(b.deltaCents!) - Math.abs(a.deltaCents!) || a.label.localeCompare(b.label) || a.key.localeCompare(b.key);
const rose = (rows: ChangedRow[]) => rows.filter((r) => r.deltaCents! > 0).sort(byChange).slice(0, RISING_EACH);

export function buildChanged(i: { leaks: LeakInput[]; shops: ShopRow[]; products: Riser[]; categories: CategoryRow[] }): ChangedPage {
  const leaks = i.leaks.map((l): ChangedRow => ({ id: `leak:${leakId(l)}`, kind: 'leak', key: l.key, label: l.name, cents: l.totalCents, deltaCents: null, reason: leakReason(l), meta: { visits: l.visits, medianCents: l.medianCents }, series: l.series }));
  const shops = rose(i.shops.map((s): ChangedRow => ({ id: `shop:${s.key}`, kind: 'shop', key: s.key, label: s.name, cents: s.cents, deltaCents: s.deltaCents, categoryKey: s.categoryKey })));
  const products = rose(i.products.map((p): ChangedRow => ({ id: `product:${p.key}`, kind: 'product', key: p.key, label: p.label, cents: p.cents, deltaCents: p.deltaCents, categoryKey: p.categoryKey, nameEn: p.nameEn, nameAr: p.nameAr })));
  const compare = i.categories.filter((c) => c.deltaCents !== 0)
    .map((c): ChangedRow => ({ id: `category:${c.key}`, kind: 'category', key: c.key, label: c.label, cents: c.cents, deltaCents: c.deltaCents, categoryKey: c.key }))
    .sort(byChange);
  return { leaks, rising: [...shops, ...products], compare };
}
