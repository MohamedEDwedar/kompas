import type { AnalyticsInput, ItemLine } from '../itemAnalytics';
import { patterns, productPrices, risers } from '../itemAnalytics';

const line = (o: Partial<ItemLine> & Pick<ItemLine, 'cycleIdx' | 'date' | 'lineTotalCents'>): ItemLine => ({
  store: 'ah', categoryKey: 'boodschappen', subcategoryId: 1, subcategoryName: 'Zuivel & eieren', discretionary: false, productId: 1, productName: 'Melk', quantityNorm: 1, unitNorm: 'l', receiptId: 1, transactionId: 1, ...o,
});
const input = (items: ItemLine[]): AnalyticsInput => ({ cycles: [{ idx: 0, start: '2026-07-24', end: '2026-08-23' }, { idx: 1, start: '2026-08-24', end: '2026-09-23' }], current: 1, items, transactions: [] });
const buy = (date: string, cents: number, receiptId: number, o: Partial<ItemLine> = {}) => line({ cycleIdx: date > '2026-08-23' ? 1 : 0, date, lineTotalCents: cents, receiptId, ...o });
const perShop = (i: AnalyticsInput) => productPrices(i, 'Melk').shops.map((s) => [s.store, s.unit, s.latestUnitCents, s.latestDate, s.buys]);

test('price per shop over time, the cheapest shop now and how often it is bought', () => {
  const i = input([buy('2026-08-05', 110, 1), buy('2026-09-02', 120, 2), buy('2026-09-05', 99, 3, { store: 'lidl' })]);
  const p = productPrices(i, 'Melk');
  expect(p.unit).toBe('l');
  expect(p.shops.map((s) => [s.store, s.unit, s.latestUnitCents, s.buys])).toEqual([['ah', 'l', 120, 2], ['lidl', 'l', 99, 1]]);
  expect(p.shops[0].series).toEqual([{ cycleIdx: 0, unitCents: 110 }, { cycleIdx: 1, unitCents: 120 }]);
  expect(p.cheapest).toBe('lidl');
  expect(p.buysPerCycle).toBe(1.5);
  expect(p.buysPerCycle).toBe(patterns(i, 'product', 'Melk', 1).buysPerCycle);
});

test('a bare name asks about every category, "name:category" about one, with the product\'s names', () => {
  const i = input([
    buy('2026-09-02', 120, 1, { productNameEn: 'Milk', productNameAr: 'حليب' }),
    buy('2026-09-03', 200, 2, { categoryKey: 'kleding', store: 'bol' }),
  ]);
  expect(productPrices(i, 'Melk').shops.map((s) => s.store)).toEqual(['ah', 'bol']);
  const one = productPrices(i, 'Melk:kleding');
  expect(one.shops.map((s) => s.store)).toEqual(['bol']);
  expect(one.buysPerCycle).toBe(patterns(i, 'product', 'Melk:kleding', 1).buysPerCycle);
  expect(productPrices(i, 'Melk')).toMatchObject({ nameEn: 'Milk', nameAr: 'حليب' });
});

test('a product with no unit price falls back to what one buy costs', () => {
  const i = input([
    buy('2026-09-02', 500, 1, { quantityNorm: null, unitNorm: null }),
    buy('2026-09-03', 450, 2, { store: 'bol', quantityNorm: null, unitNorm: null }),
  ]);
  const p = productPrices(i, 'Melk');
  expect(p.unit).toBeNull();
  expect(p.cheapest).toBe('bol');
});

test('sold in two units: the unit most buys have counts, and a shop keeps its own', () => {
  const i = input([
    buy('2026-09-01', 120, 1),
    buy('2026-09-02', 130, 2),
    buy('2026-09-03', 10, 3, { store: 'x', quantityNorm: 10, unitNorm: 'pc' }),
  ]);
  expect(productPrices(i, 'Melk')).toMatchObject({ unit: 'l', cheapest: 'ah' }); // x is priced per piece: not comparable
  expect(perShop(i)).toEqual([['ah', 'l', 130, '2026-09-02', 2], ['x', 'pc', 1, '2026-09-03', 1]]);
});

test('two units bought equally often: the most recent one is the main unit', () => {
  const i = input([buy('2026-09-01', 120, 1), buy('2026-09-03', 200, 2, { store: 'x', quantityNorm: 10, unitNorm: 'pc' })]);
  expect(productPrices(i, 'Melk')).toMatchObject({ unit: 'pc', cheapest: 'x' });
});

test('a shop selling in both units is priced in the product\'s main unit', () => {
  const i = input([buy('2026-09-01', 120, 1), buy('2026-09-02', 130, 2), buy('2026-09-04', 500, 3, { quantityNorm: 10, unitNorm: 'pc' })]);
  expect(perShop(i)).toEqual([['ah', 'l', 130, '2026-09-02', 3]]);
});

test('returns, free lines and discounts are never a price', () => {
  const i = input([
    buy('2026-09-01', 120, 1),
    buy('2026-09-05', -120, 2),
    buy('2026-09-06', 0, 3),
    buy('2026-09-07', -50, 4, { store: 'lidl' }),
  ]);
  expect(perShop(i)).toEqual([['ah', 'l', 120, '2026-09-01', 1]]); // a shop with only a return has no price
  expect(productPrices(i, 'Melk').cheapest).toBe('ah');
  expect(productPrices(i, 'Melk').shops[0].series).toEqual([{ cycleIdx: 1, unitCents: 120 }]);
});

test('a unit with no quantity, or a quantity of 0, gives no broken price', () => {
  const some = input([buy('2026-09-01', 120, 1), buy('2026-09-05', 999, 2, { quantityNorm: null }), buy('2026-09-06', 999, 3, { quantityNorm: 0 })]);
  expect(perShop(some)).toEqual([['ah', 'l', 120, '2026-09-01', 3]]);
  const none = input([buy('2026-09-05', 100, 2, { quantityNorm: null }), buy('2026-09-05', 201, 3, { quantityNorm: 0 })]);
  expect(productPrices(none, 'Melk')).toMatchObject({ unit: null, cheapest: 'ah' });
  expect(perShop(none)).toEqual([['ah', null, 151, '2026-09-05', 2]]);
});

test('a price older than the limit is shown with its day and does not compete for the cheapest; one of the day itself does', () => {
  const i = input([buy('2026-07-30', 80, 1, { store: 'lidl' }), buy('2026-09-02', 120, 2)]);
  expect(productPrices(i, 'Melk', '2026-07-30').cheapest).toBe('lidl');
  const p = productPrices(i, 'Melk', '2026-07-31');
  expect(p.cheapest).toBe('ah');
  expect(p.shops.map((s) => [s.store, s.latestUnitCents, s.latestDate])).toEqual([['ah', 120, '2026-09-02'], ['lidl', 80, '2026-07-30']]);
  expect(productPrices(i, 'Melk', '2026-09-03').cheapest).toBeNull();
});

// The review of steps 1 to 3 (S-4): a bonus of last month is no price of today.
test('the price per shop and the cheapest are before the discount; the history is what was paid', () => {
  const i = input([buy('2026-09-01', 279, 1, { fullCents: 479 }), buy('2026-09-03', 399, 2, { store: 'lidl', fullCents: 399 })]);
  const p = productPrices(i, 'Melk');
  expect(p.cheapest).toBe('lidl');
  expect(p.shops.map((s) => [s.store, s.latestUnitCents, s.series.map((x) => x.unitCents)])).toEqual([['ah', 479, [279]], ['lidl', 399, [399]]]);
  // Per litre too, and a last buy that the discount made free still says what the shop asks.
  const free = input([buy('2026-09-01', 200, 1, { quantityNorm: 2, fullCents: 300 }), buy('2026-09-05', 0, 2, { quantityNorm: 2, fullCents: 320 })]);
  expect(productPrices(free, 'Melk').shops.map((s) => [s.latestUnitCents, s.latestDate, s.series.map((x) => x.unitCents)])).toEqual([[160, '2026-09-05', [100]]]);
});

// Ruling S-10: what Kompas doubts stays in the history and decides nothing.
test('a doubted line is in the history, and has no part in the cheapest, in the figure beside it or in the unit shops are compared by', () => {
  const doubt = { doubted: true };
  const alone = input([buy('2026-09-05', 99, 1, { store: 'lidl', ...doubt }), buy('2026-09-01', 399, 2)]);
  expect(productPrices(alone, 'Melk')).toMatchObject({ cheapest: 'ah', shops: [{ store: 'ah', latestUnitCents: 399, doubted: false }, { store: 'lidl', latestUnitCents: 99, doubted: true, series: [{ unitCents: 99 }] }] });
  // Beside a sure line of the same shop, the sure one is its price.
  const both = input([buy('2026-08-05', 380, 1, { store: 'lidl' }), buy('2026-09-05', 99, 2, { store: 'lidl', ...doubt }), buy('2026-09-01', 399, 3)]);
  const lidl = productPrices(both, 'Melk').shops[0];
  expect([lidl.store, lidl.latestUnitCents, lidl.latestDate, lidl.doubted, lidl.series.map((x) => x.unitCents)]).toEqual(['lidl', 380, '2026-08-05', false, [380, 99]]);
  expect(productPrices(both, 'Melk').cheapest).toBe('lidl');
  // Two guessed lines per piece do not make the piece the unit.
  const pieces = { store: 'lidl', quantityNorm: 1, unitNorm: 'pc' as const, ...doubt };
  const units = input([buy('2026-09-01', 120, 1), buy('2026-09-02', 110, 2, { store: 'lidl' }), buy('2026-09-05', 10, 3, pieces), buy('2026-09-06', 10, 4, pieces)]);
  const p = productPrices(units, 'Melk');
  expect([p.unit, p.cheapest, p.shops.map((s) => [s.store, s.unit, s.latestUnitCents]).sort()]).toEqual(['l', 'lidl', [['ah', 'l', 120], ['lidl', 'l', 110]]]);
  expect(productPrices(input([buy('2026-09-05', 99, 1, doubt)]), 'Melk')).toMatchObject({ cheapest: null, shops: [{ store: 'ah', latestUnitCents: 99 }] });
});

test('a product never bought has no shops', () => {
  expect(productPrices(input([]), 'Melk')).toEqual({ unit: null, shops: [], cheapest: null, buysPerCycle: 0, nameEn: null, nameAr: null });
});

test('risers counts the previous period only to the same day while it is open', () => {
  const i = input([buy('2026-08-05', 100, 1), buy('2026-08-20', 900, 2), buy('2026-09-02', 300, 3)]);
  expect(risers(i, 'product', 1, null)[0]).toMatchObject({ key: 'Melk', categoryKey: 'boodschappen', cents: 300, prevCents: 1000, deltaCents: -700 });
  expect(risers(i, 'product', 1, '2026-08-13')[0]).toMatchObject({ prevCents: 100, deltaCents: 200 });
});

test('risers: biggest increase first, "Other" per category, nothing without spend this period', () => {
  const other = { subcategoryId: 0, subcategoryName: 'Other', productId: null, productName: null };
  const i = input([
    buy('2026-08-05', 100, 1, other),
    buy('2026-09-02', 150, 2, other),
    buy('2026-09-02', 700, 3, { ...other, categoryKey: 'kleding' }),
    buy('2026-08-05', 400, 4), // gone this period
    buy('2026-09-02', -20, 5, { subcategoryId: 9, subcategoryName: 'Statiegeld & korting' }),
  ]);
  expect(risers(i, 'subcategory', 1, null).map((r) => [r.key, r.categoryKey, r.deltaCents])).toEqual([['other:kleding', 'kleding', 700], ['other:boodschappen', 'boodschappen', 50]]);
  expect(risers(i, 'subcategory', 1, null, 1).map((r) => r.key)).toEqual(['other:kleding']);
});

test('risers: a discount that is all the previous days hold does not inflate the rise', () => {
  const other = { subcategoryId: 0, subcategoryName: 'Other', productId: null, productName: null };
  const i = input([buy('2026-08-05', -100, 1, other), buy('2026-08-20', 500, 2, other), buy('2026-09-02', 300, 3, other)]);
  expect(risers(i, 'subcategory', 1, '2026-08-13')[0]).toMatchObject({ cents: 300, prevCents: 0, deltaCents: 300 });
});
