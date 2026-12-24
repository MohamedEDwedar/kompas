import type { AnalyticsInput, ItemLine } from '../itemAnalytics';
import { patterns, productPrices, rankedIn, risers } from '../itemAnalytics';

const line = (o: Partial<ItemLine> & Pick<ItemLine, 'cycleIdx' | 'date' | 'lineTotalCents'>): ItemLine => ({
  store: 'ah', categoryKey: 'boodschappen', subcategoryId: 1, subcategoryName: 'Zuivel & eieren', discretionary: false, productId: 1, productName: 'Melk', quantityNorm: 1, unitNorm: 'l', receiptId: 1, transactionId: 1, ...o,
});
const input = (items: ItemLine[]): AnalyticsInput => ({ cycles: [{ idx: 0, start: '2026-07-24', end: '2026-08-23' }, { idx: 1, start: '2026-08-24', end: '2026-09-23' }], current: 1, items, transactions: [] });
const buy = (date: string, cents: number, receiptId: number, o: Partial<ItemLine> = {}) => line({ cycleIdx: date > '2026-08-23' ? 1 : 0, date, lineTotalCents: cents, receiptId, ...o });
const perShop = (i: AnalyticsInput) => productPrices(i, 'Melk').shops.map((s) => [s.store, s.unit, s.latestUnitCents, s.latestDate, s.buys]);

test('rankedIn lists the products of one category, any category', () => {
  const i = input([
    buy('2026-09-02', 120, 1),
    buy('2026-09-03', 5000, 2, { categoryKey: 'kleding', productId: 2, productName: 'T-shirt', subcategoryName: 'Non-food', quantityNorm: null, unitNorm: null }),
  ]);
  expect(rankedIn(i, 'kleding', 1).map((r) => [r.key, r.totalCents])).toEqual([['T-shirt', 5000]]);
  expect(rankedIn(i, 'boodschappen', 1).map((r) => r.key)).toEqual(['Melk']);
});

test('rankedIn keeps the bare key and that category\'s own history for a product bought under two', () => {
  const i = input([
    buy('2026-08-05', 100, 1),
    buy('2026-09-02', 120, 2),
    buy('2026-09-03', 300, 3, { categoryKey: 'kleding' }),
    buy('2026-09-04', 50, 4, { productId: 2, productName: 'Kwark' }),
  ]);
  expect(rankedIn(i, 'boodschappen', 1).map((r) => [r.key, r.categoryKey, r.totalCents, r.prevTotalCents])).toEqual([['Melk', 'boodschappen', 120, 100], ['Kwark', 'boodschappen', 50, 0]]);
  expect(rankedIn(i, 'boodschappen', 1, 1).map((r) => r.key)).toEqual(['Melk']);
});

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
