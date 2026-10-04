import { groupItems } from '../groupItems';
const it = (id: number, name: string, priceCents: number, discount = false, qty = 1, discountCents = 0) => ({ id, name, qty, kind: 'nonfood', priceCents, discountCents, discount, needsReview: false, productId: null, subcategoryId: null, canonicalName: null, nameEn: null, nameAr: null });
test('identical lines merge with a count; a discount stays its own row directly under the line it lowers', () => {
  const g = groupItems([it(1, 'Kinder jurk', 699), it(2, 'Kinder jurk', 699), it(3, 'Kinder jurk', 699), it(4, 'Korting', 100, true), it(5, 'Melk', 199)]);
  expect(g.map((x) => [x.name, x.count, x.priceCents, x.discount])).toEqual([['Kinder jurk', 2, 1398, false], ['Kinder jurk', 1, 699, false], ['Korting', 1, 100, true], ['Melk', 1, 199, false]]);
  expect(g[0].ids).toEqual([1, 2]);
  expect(g[0].item.id).toBe(1);
  expect(g[1].ids).toEqual([3]);
});
test('the same name at another price is another row', () => {
  expect(groupItems([it(1, 'Melk', 199), it(2, 'Melk', 219)])).toHaveLength(2);
});
test('non-consecutive identical lines merge into the first; order is first appearance', () => {
  const g = groupItems([it(1, 'Melk', 199), it(2, 'Brood', 150), it(3, 'Melk', 199), it(4, 'Melk', 199), it(5, 'Korting', 50, true), it(6, 'Korting', 50, true)]);
  expect(g.map((x) => [x.name, x.count])).toEqual([['Melk', 2], ['Brood', 1], ['Melk', 1], ['Korting', 1], ['Korting', 1]]);
});
test('a different qty (weighed line) is not merged', () => {
  expect(groupItems([it(1, 'Appels', 300, false, 1.2), it(2, 'Appels', 300, false, 1)])).toHaveLength(2);
});
test('a line followed by a discount starts its own row; the discount stays directly under it', () => {
  const g = groupItems([it(1, 'Milk', 199), it(2, 'Bread', 150), it(3, 'Milk', 199), it(4, 'Discount', 50, true)]);
  expect(g.map((x) => x.name)).toEqual(['Milk', 'Bread', 'Milk', 'Discount']);
  expect(g.map((x) => x.count)).toEqual([1, 1, 1, 1]);
});
test('[A, A] still merges to 2x', () => {
  const g = groupItems([it(1, 'A', 100), it(2, 'A', 100)]);
  expect(g.map((x) => [x.name, x.count, x.priceCents])).toEqual([['A', 2, 200]]);
});
test('identical products merge only when their discounts match', () => {
  expect(groupItems([it(1, 'Pizza', 399, false, 1, 100), it(2, 'Pizza', 399, false, 1, 100), it(3, 'Pizza', 399)]).map((x) => [x.count, x.discountCents])).toEqual([[2, 200], [1, 0]]);
});
