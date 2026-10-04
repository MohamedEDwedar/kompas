import { linesMatchTotal } from '../sanity';

// Shops repair Task 5: a receipt whose lines (minus discounts) are far from its total was misread.
const r = (total: number, lines: [number, number][]) => ({ total_cents: total, items: lines.map(([line_total_cents, discount_cents]) => ({ line_total_cents, discount_cents })) });
test('lines minus discounts within €0.05 or 1 % of the total match', () => {
  expect(linesMatchTotal(r(4993, [[4993, 0]]))).toBe(true);
  expect(linesMatchTotal(r(4993, [[5098, 100]]))).toBe(true);   // 4 998 vs 4 993: 5 cents
  expect(linesMatchTotal(r(10000, [[10090, 0]]))).toBe(true);   // 90 cents = 0.9 %
  expect(linesMatchTotal(r(4993, [[34251, 0]]))).toBe(false);  // 49 × €6.99 for a €49.93 receipt
});
