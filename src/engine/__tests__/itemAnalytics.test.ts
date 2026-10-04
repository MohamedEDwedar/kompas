import raw from '../../../tests/fixtures/analytics/six-cycles.json';
import { spendTree, ranked, compare, movers, patterns, discretionarySplit, receiptCoverage, trendOf, median, dataStart, totalsBy, type AnalyticsInput } from '../itemAnalytics';

const fx = raw as AnalyticsInput;

test('tree shares sum to 1 per parent and no_receipt equals uncovered spend', () => {
  const tree = spendTree(fx, 6);
  const g = tree.find((n) => n.key === 'boodschappen')!;
  expect(g.totalCents).toBe(53636);
  expect(g.children!.reduce((a, c) => a + c.shareOfParent, 0)).toBeCloseTo(1, 5);
  expect(g.children!.find((c) => c.noReceipt)!.totalCents).toBe(11800);
  expect(tree.reduce((a, c) => a + c.shareOfParent, 0)).toBeCloseTo(1, 5);
  // Products under a subcategory; a receiptless category splits by the transaction's own subcategory.
  const fruit = g.children!.find((c) => c.key === 'fruit')!;
  expect(fruit.children!.map((p) => p.key)).toEqual(['banaan', 'appel']);
  expect(fruit.children!.reduce((a, c) => a + c.shareOfParent, 0)).toBeCloseTo(1, 5);
  expect(tree.find((n) => n.key === 'uiteten')!.children!.map((c) => [c.label, c.totalCents])).toEqual([['Restaurant', 2450]]);
});

test('the tree defaults to the current cycle and never counts an unlinked receipt', () => {
  const unlinked = { ...fx, items: [...fx.items, { ...fx.items[0], cycleIdx: 6, transactionId: null, receiptId: 999, lineTotalCents: 5000 }] };
  expect(spendTree(unlinked).find((n) => n.key === 'boodschappen')!.totalCents).toBe(53636);
  expect(spendTree(unlinked).find((n) => n.key === 'boodschappen')!.children!.find((c) => c.key === 'fruit')!.totalCents)
    .toBe(spendTree(fx, 6).find((n) => n.key === 'boodschappen')!.children!.find((c) => c.key === 'fruit')!.totalCents);
});

test('ranked products under Fruit', () => {
  const r = ranked(fx, 'product', 'fruit', 6);
  expect(r[0].label).toBe('banaan');
  expect(r[0].trend).toBe('rising');
  expect(r[0].sparkline).toHaveLength(12);
  expect(r[0].sparkline.slice(0, 5)).toEqual([0, 0, 0, 0, 0]); // no cycles before the first
  expect(r[0].unit).toBe('kg');
  expect(r[0].avgUnitPriceCents).toBe(204);
  expect(r[0].deltaPrevCents).toBe(r[0].totalCents - r[0].prevTotalCents);
  expect(r[0].firstSeen).toBe('2026-03-27');
  expect(r[1]).toMatchObject({ label: 'appel', trend: 'stable', deltaMedianPct: 0 });
});

test('ranked categories and subcategories; limit', () => {
  expect(ranked(fx, 'category', null, 6).map((r) => r.key)).toEqual(['boodschappen', 'uiteten']);
  const subs = ranked(fx, 'subcategory', 'boodschappen', 6, 2);
  expect(subs).toHaveLength(2);
  expect(subs[0].key).toBe('voorraad');
  expect(ranked(fx, 'subcategory', 'boodschappen', 6).find((s) => s.key === 'snacks-zoet')!.discretionary).toBe(true);
});

test('movers up includes snacks, down includes alcohol', () => {
  const m = movers(fx, 6);
  expect(m.up.map((x) => x.label)).toContain('Snacks & zoet');
  expect(m.down.map((x) => x.label)).toContain('Alcohol');
  expect(m.down.map((x) => x.label)).toContain('bier');
});

test('compare two cycles per subcategory', () => {
  const c = compare(fx, 6, 5, 'subcategory', 'boodschappen');
  expect(c.find((r) => r.key === 'alcohol')).toEqual({ key: 'alcohol', label: 'Alcohol', aCents: 200, bCents: 800, deltaCents: -600 });
});

test('patterns: unit price drift + 14 % over 6 cycles', () => {
  const p = patterns(fx, 'product', 'banaan', 6);
  expect(p.priceDriftPct).toBeCloseTo(14, 0);
  expect([p.unitPriceNowCents, p.unitPrice6AgoCents]).toEqual([204, 179]);
  expect(p.storeSplit.map((s) => s.store)).toEqual(['Lidl', 'Jumbo', 'Albert Heijn']);
  expect(p.buysPerCycle).toBe(3);
  expect(p.perBuy.unit).toBe('kg');
  expect(p.sameMonthLastYearCents).toBeNull();
  expect(p.typicalWeekday).not.toBeNull();
});

test('discretionary split and coverage', () => {
  expect(discretionarySplit(fx, 6).boodschappen).toEqual({ discretionaryCents: 800, stapleCents: 41836 - 800 });
  expect(discretionarySplit(fx, 6).uiteten).toEqual({ discretionaryCents: 0, stapleCents: 2450 });
  expect(receiptCoverage(fx, 6, 'boodschappen').share).toBeCloseTo(0.78, 2);
  expect(receiptCoverage(fx, 6, 'kleding')).toEqual({ coveredCents: 0, totalCents: 0, share: 0 });
});

test('trend and median helpers', () => {
  expect(trendOf([10, 10, 11, 10, 10, 10])).toBe('stable');
  expect(trendOf([10, 12, 14, 16, 18, 20])).toBe('rising');
  expect(median([3, 1, 2])).toBe(2);
  expect(median([])).toBe(0);
});

test('cycles before the first data are not history: no zero medians or false rises for a new install', () => {
  const late = { ...fx, items: fx.items.filter((l) => l.cycleIdx >= 4), transactions: fx.transactions.filter((t) => t.cycleIdx >= 4) };
  const appel = ranked(late, 'product', 'fruit', 6).find((r) => r.label === 'appel')!;
  expect(appel.median6Cents).toBe(300); // cycles 4 and 5 only, not four empty cycles before them
  expect(appel.trend).toBe('stable');
  const first = ranked(late, 'product', 'fruit', 4).find((r) => r.label === 'appel')!;
  expect([first.median6Cents, first.deltaMedianPct, first.trend]).toEqual([0, null, 'stable']);
  expect(dataStart(late)).toBe(4);
  expect(totalsBy(late, 'category', null, 5)).toEqual({ boodschappen: expect.any(Number), uiteten: 2450 });
});

// Q7: a young install has one cycle with data: the rate is per cycle with data, not per loaded cycle.
test('buysPerCycle divides by the cycles since the first data, not by six', () => {
  const young = { ...fx, items: fx.items.filter((l) => l.cycleIdx === 6), transactions: fx.transactions.filter((t) => t.cycleIdx === 6) };
  const buys = new Set(young.items.filter((l) => l.productName === 'banaan').map((l) => l.receiptId)).size;
  expect(buys).toBeGreaterThan(1);
  expect(patterns(young, 'product', 'banaan', 6).buysPerCycle).toBe(buys);
});

test('Q4: a receipt over its debit never pushes a share above 100 %', () => {
  const over = { ...fx, items: [...fx.items, { ...fx.items[0], cycleIdx: 6, transactionId: 1, receiptId: 998, lineTotalCents: 900000 }] };
  const g = spendTree(over, 6).find((n) => n.key === fx.items[0].categoryKey)!;
  for (const c of g.children!) expect(c.shareOfParent).toBeLessThanOrEqual(1);
});
