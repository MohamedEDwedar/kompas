import { trend } from './analytics';

// Phase 9 (phone spec §15.13, F27): the staples basket priced per store, and one product's unit-price history.
// Pure, integer cents per normalised unit (kg, l, pc).
export interface PricedLine { productId: number; store: string; date: string; qty: number; quantityNorm: number | null; unitNorm: 'kg' | 'l' | 'pc' | null; lineTotalCents: number; discountCents: number }

export function unitPriceCents(l: PricedLine): number | null {
  if (!l.unitNorm || !l.quantityNorm) return null;
  return Math.round((l.lineTotalCents - l.discountCents) / l.quantityNorm);
}

/** The yyyy-MM-dd `months` calendar months before `now` (the day clamped to the month's end). */
function monthsAgo(now: Date, months: number): string {
  const [y, m, d] = now.toISOString().slice(0, 10).split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}
/** The first day basketCompare and staples look at (twelve months back). */
export const basketSince = (now: Date, months = 12): string => monthsAgo(now, months);
/** The lower middle value (a real price, never an average of two). */
const lowerMedian = (xs: number[]): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
};

export interface StaplePick { productId: number; buys: number }
export function staples(lines: PricedLine[], now: Date, months = 12, limit = 30): StaplePick[] {
  const since = monthsAgo(now, months);
  const buys = new Map<number, number>();
  for (const l of lines) if (l.date >= since) buys.set(l.productId, (buys.get(l.productId) ?? 0) + 1);
  return [...buys].map(([productId, b]) => ({ productId, buys: b })).sort((a, b) => b.buys - a.buys || a.productId - b.productId).slice(0, limit);
}

export interface BasketRow { store: string; coverage: number; totalCents: number; missing: number[] }

/**
 * Per store: the staples it has a price for, each at the store's latest unit price × the product's typical
 * quantity (median normalised quantity, else the line itself). A store covering less than `minCoverage` of the
 * staples is left out; cheapest first.
 */
export function basketCompare(lines: PricedLine[], now: Date, opts: { months?: number; limit?: number; minCoverage?: number } = {}): BasketRow[] {
  const { months = 12, limit = 30, minCoverage = 0.6 } = opts;
  const picks = staples(lines, now, months, limit);
  if (!picks.length) return [];
  const since = monthsAgo(now, months);
  const recent = lines.filter((l) => l.date >= since);
  // Performance A: one pass over the lines for each product's quantities and each store's latest line per product
  // (it filtered and sorted every line again per store and staple).
  const quantities = new Map<number, number[]>();
  const latestOf = new Map<string, PricedLine>();
  for (const l of recent) {
    if (l.quantityNorm) {
      const q = quantities.get(l.productId);
      if (q) q.push(l.quantityNorm); else quantities.set(l.productId, [l.quantityNorm]);
    }
    const k = `${l.store}\u0000${l.productId}`;
    const prev = latestOf.get(k);
    // The first line of the newest date wins, as a stable sort by date descending picked it.
    if (!prev || l.date > prev.date) latestOf.set(k, l);
  }
  const typical = new Map(picks.map((p) => [p.productId, lowerMedian(quantities.get(p.productId) ?? []) ?? 1]));
  const rows: BasketRow[] = [];
  for (const store of [...new Set(recent.map((l) => l.store))].sort()) {
    let totalCents = 0;
    const missing: number[] = [];
    for (const p of picks) {
      const latest = latestOf.get(`${store}\u0000${p.productId}`);
      if (!latest) { missing.push(p.productId); continue; }
      const unit = unitPriceCents(latest);
      totalCents += unit != null ? Math.round(unit * typical.get(p.productId)!) : latest.lineTotalCents - latest.discountCents;
    }
    const coverage = (picks.length - missing.length) / picks.length;
    if (coverage >= minCoverage) rows.push({ store, coverage: Math.round(coverage * 100) / 100, totalCents, missing });
  }
  return rows.sort((a, b) => a.totalCents - b.totalCents || a.store.localeCompare(b.store));
}

export interface PricePoint { date: string; store: string; unitPriceCents: number }
export interface PriceHistory { points: PricePoint[]; now: number | null; sixCyclesAgo: number | null; driftPct: number | null; trend: 'rising' | 'stable' | 'falling' | null; perStore: { store: string; unitPriceCents: number; date: string }[] }

/** One product's unit prices over `months`: the latest, the monthly median six months back, the drift and trend, the latest per store. */
export function priceHistory(lines: PricedLine[], productId: number, now: Date, months = 12): PriceHistory {
  const since = monthsAgo(now, months);
  const points = lines
    .filter((l) => l.productId === productId && l.date >= since)
    .map((l) => ({ date: l.date, store: l.store, unitPriceCents: unitPriceCents(l) }))
    .filter((p): p is PricePoint => p.unitPriceCents != null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.store.localeCompare(b.store));
  const byMonth = new Map<string, number[]>();
  for (const p of points) byMonth.set(p.date.slice(0, 7), [...(byMonth.get(p.date.slice(0, 7)) ?? []), p.unitPriceCents]);
  const series = [...byMonth.keys()].sort().map((k) => lowerMedian(byMonth.get(k)!)!);
  const nowPrice = points.at(-1)?.unitPriceCents ?? null;
  const sixAgo = series.length >= 6 ? series[series.length - 6] : series[0] ?? null;
  const perStore = [...new Set(points.map((p) => p.store))]
    .map((store) => { const last = points.filter((p) => p.store === store).at(-1)!; return { store, unitPriceCents: last.unitPriceCents, date: last.date }; })
    .sort((a, b) => a.unitPriceCents - b.unitPriceCents || a.store.localeCompare(b.store));
  return {
    points, now: nowPrice, sixCyclesAgo: sixAgo,
    driftPct: nowPrice != null && sixAgo ? Math.round(((nowPrice - sixAgo) / sixAgo) * 100) : null,
    trend: series.length >= 3 ? trend(series) : null,
    perStore,
  };
}
// ponytail: calendar months stand in for pay cycles; pass the cycle list in when "6 periodes geleden" drifts by more than one.
