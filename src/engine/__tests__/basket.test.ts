import { basketCompare, priceHistory, staples, unitPriceCents, type PricedLine } from '../basket';

// Phase 9 Task 2 (phone spec §15.13, F27): the staples basket per store and a product's unit-price history.
const now = new Date('2026-09-13T12:00:00+02:00');
const L = (productId: number, store: string, date: string, total: number, q: number | null = 1, unit: PricedLine['unitNorm'] = 'pc', discount = 0): PricedLine =>
  ({ productId, store, date, qty: 1, quantityNorm: q, unitNorm: unit, lineTotalCents: total, discountCents: discount });

test('unit price uses the normalised quantity and the discount', () => {
  expect(unitPriceCents(L(1, 'lidl', '2026-09-01', 258, 1.2, 'kg', 20))).toBe(198);
  expect(unitPriceCents(L(1, 'lidl', '2026-09-01', 258, null, null))).toBeNull();
  expect(unitPriceCents(L(1, 'lidl', '2026-09-01', 258, 0, 'kg'))).toBeNull();
});

test('staples: most-bought products of the last 12 months first, capped', () => {
  const lines = [...Array(5)].map((_, i) => L(1, 'lidl', `2026-0${i + 4}-01`, 100)).concat([L(2, 'ah', '2026-09-01', 100)], [L(3, 'ah', '2025-01-01', 100)]);
  expect(staples(lines, now, 12, 30)).toEqual([{ productId: 1, buys: 5 }, { productId: 2, buys: 1 }]);
  expect(staples(lines, now, 12, 1).map((s) => s.productId)).toEqual([1]);
});

test('basket per store with coverage, cheapest first, hidden under 60 %', () => {
  const lines = [
    L(1, 'lidl', '2026-09-01', 199, 1, 'kg'), L(1, 'ah', '2026-09-02', 235, 1, 'kg'), L(1, 'jumbo', '2026-09-03', 219, 1, 'kg'),
    L(2, 'lidl', '2026-09-01', 109, 1, 'l'), L(2, 'ah', '2026-09-02', 119, 1, 'l'),
    L(3, 'ah', '2026-09-02', 300, 1, 'pc'), L(3, 'lidl', '2026-08-02', 280, 1, 'pc'),
    L(4, 'lidl', '2026-09-01', 150, 1, 'pc'), L(5, 'ah', '2026-09-01', 150, 1, 'pc'),
  ];
  const rows = basketCompare(lines, now, { limit: 5 });
  expect(rows.map((r) => r.store)).toEqual(['lidl', 'ah']); // jumbo covers 1 of 5 = 20 %
  expect(rows[0]).toEqual({ store: 'lidl', coverage: 0.8, totalCents: 199 + 109 + 280 + 150, missing: [5] });
  expect(rows[1]).toEqual({ store: 'ah', coverage: 0.8, totalCents: 235 + 119 + 300 + 150, missing: [4] });
});

test('the basket prices each staple at its typical quantity and the store\'s latest unit price', () => {
  const lines = [L(1, 'lidl', '2026-08-01', 300, 1.5, 'kg'), L(1, 'lidl', '2026-09-01', 220, 1, 'kg'), L(1, 'ah', '2026-09-01', 500, 2, 'kg')];
  // typical quantity = median of 1.5, 1, 2 = 1.5 kg; lidl's latest is € 2,20/kg, ah's € 2,50/kg
  expect(basketCompare(lines, now).map((r) => [r.store, r.totalCents])).toEqual([['lidl', 330], ['ah', 375]]);
});

test('no purchases: no basket, empty history', () => {
  expect(basketCompare([], now)).toEqual([]);
  expect(priceHistory([], 1, now)).toEqual({ points: [], now: null, sixCyclesAgo: null, driftPct: null, trend: null, perStore: [] });
});

test('price history: latest per store, drift against six months ago, rising trend', () => {
  const lines = [1.89, 1.92, 1.95, 2.01, 2.08, 2.15].map((p, i) => L(7, 'lidl', `2026-0${i + 3}-10`, Math.round(p * 100), 1, 'kg'));
  const h = priceHistory([...lines, L(7, 'ah', '2026-08-20', 235, 1, 'kg'), L(8, 'ah', '2026-08-20', 999, 1, 'kg')], 7, now);
  expect([h.now, h.sixCyclesAgo, h.driftPct, h.trend]).toEqual([235, 189, 24, 'rising']);
  expect(h.perStore).toEqual([{ store: 'lidl', unitPriceCents: 215, date: '2026-08-10' }, { store: 'ah', unitPriceCents: 235, date: '2026-08-20' }]);
  expect(h.points).toHaveLength(7);
});
