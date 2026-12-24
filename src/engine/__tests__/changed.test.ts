import type { CategoryRow } from '@/data/repos/money';
import type { ShopRow } from '@/services/stores/shopTotals';
import { buildChanged, leakReason } from '../changed';
import { risers, type ItemLine, type Riser } from '../itemAnalytics';
import type { LeakInput } from '../leaks';

// The fixtures are typed as the readers' own rows, so `tsc` fails if `CategoryRow` or `ShopRow` stops satisfying buildChanged.
const leak = (o: Partial<LeakInput> = {}): LeakInput => ({ key: 'coffee', name: 'Coffee Company', visits: 9, medianCents: 420, totalCents: 3800, series: [3, 5, 9], ...o });
const shop = (key: string, name: string, deltaCents: number): ShopRow => ({ key, name, categoryKey: 'boodschappen', cents: 5000, beforeCents: 5000 - deltaCents, deltaCents });
const riser = (key: string, deltaCents: number, o: Partial<Riser> = {}): Riser => ({ key, label: key, categoryKey: 'boodschappen', cents: 900, prevCents: 900 - deltaCents, deltaCents, ...o });
const category = (key: string, label: string, deltaCents: number): CategoryRow => ({ key, label, kind: 'variable', cents: 3000, beforeCents: 3000 - deltaCents, deltaCents });
const empty = { leaks: [], shops: [], products: [], categories: [] };

test('a leak says why it is one, from the engine thresholds', () => {
  expect(leakReason(leak())).toBe('small-frequent');
  expect(leakReason(leak({ visits: 6, medianCents: 1500 }))).toBe('small-frequent');
  expect(leakReason(leak({ visits: 5, medianCents: 420 }))).toBe('habit');
  expect(leakReason(leak({ visits: 9, medianCents: 1501 }))).toBe('habit');
  expect(leakReason(leak({ key: 'receipt-kinds' }))).toBe('receipt-kinds');
});

test('a leak row carries its reason, figures and series, and never the shop name in its meta', () => {
  const [row] = buildChanged({ ...empty, leaks: [leak()] }).leaks;
  expect(row).toEqual({ id: 'leak:coffee', kind: 'leak', key: 'coffee', label: 'Coffee Company', cents: 3800, deltaCents: null, reason: 'small-frequent', meta: { visits: 9, medianCents: 420 }, series: [3, 5, 9] });
});

test('rising keeps only increases, biggest first, shops before products; compare keeps what moved, either way', () => {
  const page = buildChanged({
    leaks: [],
    shops: [shop('lidl', 'Lidl', 200), shop('ah', 'Albert Heijn', 1000), shop('jumbo', 'Jumbo', -1000), shop('dirk', 'Dirk', 0)],
    products: [riser('Brood', -300), riser('Kaas', 100), riser('Melk', 200, { nameEn: 'Milk', nameAr: 'حليب', categoryKey: 'kleding' })],
    categories: [category('uiteten', 'Uit eten', 500), category('wonen', 'Wonen', 0), category('kleding', 'Kleding', -900)],
  });
  expect(page.rising.map((r) => [r.kind, r.key, r.deltaCents])).toEqual([['shop', 'ah', 1000], ['shop', 'lidl', 200], ['product', 'Melk', 200], ['product', 'Kaas', 100]]);
  expect(page.rising[2]).toEqual({ id: 'product:Melk', kind: 'product', key: 'Melk', label: 'Melk', cents: 900, deltaCents: 200, categoryKey: 'kleding', nameEn: 'Milk', nameAr: 'حليب' });
  expect(page.compare.map((r) => [r.key, r.categoryKey, r.deltaCents])).toEqual([['kleding', 'kleding', -900], ['uiteten', 'uiteten', 500]]);
});

test('rising holds five shops and five products, the biggest, whatever order they arrive in', () => {
  const deltas = [1, 6, 3, 5, 2, 4];
  const page = buildChanged({ ...empty, shops: deltas.map((d) => shop(`s${d}`, `S${d}`, d)), products: deltas.map((d) => riser(`p${d}`, d)) });
  expect(page.rising.map((r) => r.key)).toEqual(['s6', 's5', 's4', 's3', 's2', 'p6', 'p5', 'p4', 'p3', 'p2']);
});

test('equal changes are ordered by label, and the inputs are left as they were', () => {
  const input = {
    leaks: [],
    shops: [shop('z', 'Zeeman', 100), shop('a', 'Action', 100)],
    products: [riser('Peer', 100), riser('Appel', 100)],
    categories: [category('wonen', 'Wonen', -100), category('auto', 'Auto', 100)],
  };
  const before = JSON.stringify(input);
  const page = buildChanged(input);
  expect(page.rising.map((r) => r.label)).toEqual(['Action', 'Zeeman', 'Appel', 'Peer']);
  expect(page.compare.map((r) => r.label)).toEqual(['Auto', 'Wonen']);
  expect(JSON.stringify(input)).toBe(before);
});

test('two "Other" rows from risers stay two rows, each with its own id and category', () => {
  const line = (cycleIdx: number, categoryKey: string, lineTotalCents: number): ItemLine => ({ cycleIdx, categoryKey, lineTotalCents, date: cycleIdx ? '2026-09-02' : '2026-08-02', store: 'ah', subcategoryId: 0, subcategoryName: 'Other', discretionary: false, productId: null, productName: null, quantityNorm: null, unitNorm: null, receiptId: 1, transactionId: 1 });
  const products = risers({ cycles: [{ idx: 0, start: '2026-07-24', end: '2026-08-23' }, { idx: 1, start: '2026-08-24', end: '2026-09-23' }], current: 1, items: [line(0, 'boodschappen', 100), line(0, 'kleding', 100), line(1, 'boodschappen', 400), line(1, 'kleding', 600)], transactions: [] }, 'subcategory', 1, null);
  const { rising } = buildChanged({ ...empty, products });
  expect(rising.map((r) => [r.label, r.categoryKey])).toEqual([['Other', 'kleding'], ['Other', 'boodschappen']]);
  expect(new Set(rising.map((r) => r.id)).size).toBe(2);
});

test('nothing changed is three empty sections, not an error', () => {
  expect(buildChanged(empty)).toEqual({ leaks: [], rising: [], compare: [] });
});
