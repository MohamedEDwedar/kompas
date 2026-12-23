import { compare, movers, patterns, ranked, spendTree, totalsBy, type AnalyticsInput, type ItemLine } from '../itemAnalytics';

const line = (o: Partial<ItemLine> & Pick<ItemLine, 'cycleIdx' | 'categoryKey' | 'lineTotalCents'>): ItemLine => ({
  date: o.cycleIdx ? '2026-09-02' : '2026-08-02', store: 'ah', subcategoryId: 0, subcategoryName: 'Other', discretionary: false, productId: null, productName: null, quantityNorm: null, unitNorm: null, receiptId: 1, transactionId: 1, ...o,
});
const input = (items: ItemLine[]): AnalyticsInput => ({ cycles: [{ idx: 0, start: '2026-07-24', end: '2026-08-23' }, { idx: 1, start: '2026-08-24', end: '2026-09-23' }], current: 1, items, transactions: [] });

const two = input([
  line({ cycleIdx: 0, categoryKey: 'boodschappen', lineTotalCents: 1500 }),
  line({ cycleIdx: 0, categoryKey: 'kleding', lineTotalCents: 2000 }),
  line({ cycleIdx: 1, categoryKey: 'boodschappen', lineTotalCents: 1500 }),
  line({ cycleIdx: 1, categoryKey: 'kleding', lineTotalCents: 2600, receiptId: 2 }),
]);

test('across categories "Other" is one row per category, and a rise in one does not show in the other', () => {
  expect(ranked(two, 'subcategory', null, 1).map((r) => [r.key, r.label, r.categoryKey, r.totalCents])).toEqual([['other:kleding', 'Other', 'kleding', 2600], ['other:boodschappen', 'Other', 'boodschappen', 1500]]);
  expect(movers(two, 1).up.map((r) => [r.key, r.categoryKey, r.deltaPrevCents])).toEqual([['other:kleding', 'kleding', 600]]);
  expect(movers(two, 1).down).toEqual([]);
  expect(compare(two, 1, 0, 'subcategory', null).map((r) => [r.key, r.categoryKey, r.deltaCents])).toEqual([['other:boodschappen', 'boodschappen', 0], ['other:kleding', 'kleding', 600]]);
  expect(totalsBy(two, 'subcategory', null, 1)).toEqual({ 'other:boodschappen': 1500, 'other:kleding': 2600 });
  expect(patterns(two, 'subcategory', 'other:kleding', 1).perBuy.cents).toBe(2300);
  expect(patterns(two, 'subcategory', 'other', 1).storeSplit[0].totalCents).toBe(7600); // a bare name asks about it everywhere
});

test('inside one category the key stays "other"', () => {
  expect(ranked(two, 'subcategory', 'kleding', 1).map((r) => [r.key, r.totalCents])).toEqual([['other', 2600]]);
  // Only one category has it: nothing to tell apart.
  expect(ranked(input([line({ cycleIdx: 1, categoryKey: 'kleding', lineTotalCents: 100 })]), 'subcategory', null, 1).map((r) => r.key)).toEqual(['other']);
});

test('a named subcategory paid under two categories is told apart the same way', () => {
  const i = input([
    line({ cycleIdx: 1, categoryKey: 'boodschappen', lineTotalCents: 100, subcategoryId: 5, subcategoryName: 'Non-food', productName: 'Spons', productId: 1 }),
    line({ cycleIdx: 1, categoryKey: 'kleding', lineTotalCents: 300, subcategoryId: 5, subcategoryName: 'Non-food', productName: 'T-shirt', productId: 2 }),
  ]);
  expect(ranked(i, 'subcategory', null, 1).map((r) => r.key)).toEqual(['non-food:kleding', 'non-food:boodschappen']);
  expect(ranked(i, 'product', 'non-food:kleding', 1).map((r) => r.key)).toEqual(['T-shirt']);
  expect(ranked(i, 'product', 'non-food', 1).map((r) => r.key)).toEqual(['T-shirt', 'Spons']);
});

test('an "Other" of 0 or less is not shown anywhere, and the discount is not counted as spend without a receipt', () => {
  const i: AnalyticsInput = {
    ...input([line({ cycleIdx: 1, categoryKey: 'boodschappen', lineTotalCents: 2500, subcategoryId: 1, subcategoryName: 'Fruit' }), line({ cycleIdx: 1, categoryKey: 'boodschappen', lineTotalCents: -500 })]),
    transactions: [{ cycleIdx: 1, date: '2026-09-02', categoryKey: 'boodschappen', subcategoryId: null, amountCents: -2000, receiptId: 1 }, { cycleIdx: 1, date: '2026-09-03', categoryKey: 'boodschappen', subcategoryId: null, amountCents: -1000, receiptId: null }],
  };
  expect(spendTree(i)[0].children!.map((c) => [c.key, c.totalCents])).toEqual([['fruit', 2500], ['no_receipt', 1000]]);
  for (const parent of ['boodschappen', null]) {
    expect(ranked(i, 'subcategory', parent, 1).map((r) => r.key)).toEqual(['fruit']);
    expect(totalsBy(i, 'subcategory', parent, 1)).toEqual({ fruit: 2500 });
    expect(compare(i, 1, 0, 'subcategory', parent).map((r) => r.key)).toEqual(['fruit']);
  }
  expect([...movers(i, 1).up, ...movers(i, 1).down].map((r) => r.key)).toEqual(['fruit']);
});

test('a discount with no other line never makes the remainder larger than its category', () => {
  const i: AnalyticsInput = { ...input([line({ cycleIdx: 1, categoryKey: 'kleding', lineTotalCents: -100 })]), transactions: [{ cycleIdx: 1, date: '2026-09-02', categoryKey: 'kleding', subcategoryId: null, amountCents: -500, receiptId: 1 }] };
  expect(spendTree(i)[0].children!.map((c) => [c.key, c.totalCents, c.shareOfParent])).toEqual([['no_receipt', 500, 1]]);
});

const melk = (categoryKey: string, cycleIdx: number, lineTotalCents: number, store = 'ah') => line({ cycleIdx, categoryKey, lineTotalCents, store, subcategoryId: 5, subcategoryName: 'Non-food', productId: 1, productName: 'Melk' });
const both = input([melk('boodschappen', 0, 100), melk('kleding', 0, 300, 'bol'), melk('boodschappen', 1, 100), melk('kleding', 1, 900, 'bol')]);

test('a product bought under two categories is one row per category on lists that mix them', () => {
  const rows = [['Melk:kleding', 'Melk', 'kleding', 900], ['Melk:boodschappen', 'Melk', 'boodschappen', 100]];
  const out = (rs: ReturnType<typeof ranked>) => rs.map((r) => [r.key, r.label, r.categoryKey, r.totalCents]);
  expect(out(ranked(both, 'product', null, 1))).toEqual(rows);
  expect(out(ranked(both, 'product', 'non-food', 1))).toEqual(rows);
  expect(movers(both, 1).up.filter((r) => r.label === 'Melk').map((r) => [r.categoryKey, r.deltaPrevCents])).toEqual([['kleding', 600]]);
  expect(compare(both, 1, 0, 'product', null).map((r) => [r.key, r.categoryKey, r.deltaCents])).toEqual([['Melk:boodschappen', 'boodschappen', 0], ['Melk:kleding', 'kleding', 600]]);
  expect(patterns(both, 'product', 'Melk:kleding', 1).storeSplit.map((s) => s.store)).toEqual(['bol']);
});

test('inside one category a product keeps its own key and only that category counts', () => {
  expect(ranked(both, 'product', 'non-food:boodschappen', 1).map((r) => [r.key, r.totalCents])).toEqual([['Melk', 100]]);
  expect(patterns(both, 'product', 'Melk', 1, 'non-food:boodschappen').storeSplit.map((s) => s.store)).toEqual(['ah']);
});

test('a category-qualified key matches even when only one category has the name', () => {
  const one = input([melk('kleding', 1, 900)]);
  expect(ranked(one, 'product', 'non-food:kleding', 1).map((r) => r.key)).toEqual(['Melk']);
  expect(ranked(one, 'product', 'non-food:boodschappen', 1)).toEqual([]);
});

test('a bare product name asks about every category, a year ago too', () => {
  const year = { ...both, cycles: Array.from({ length: 13 }, (_, idx) => ({ idx, start: '2026-01-01', end: '2026-01-31' })), items: [melk('boodschappen', 0, 100), melk('kleding', 0, 300), melk('boodschappen', 12, 100), melk('kleding', 12, 100)] };
  expect(patterns(year, 'product', 'Melk', 12).sameMonthLastYearCents).toBe(400);
});
