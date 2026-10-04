import { linesMatchTotal } from '../sanity';

// Final review M2: the tolerance edges (max of 5 cents and round(1 %)).
const r = (total: number, lines: [number, number][]) => ({ total_cents: total, items: lines.map(([line_total_cents, discount_cents]) => ({ line_total_cents, discount_cents })) });

test('a €1.00 total allows 5 cents over and no more', () => {
  expect(linesMatchTotal(r(100, [[105, 0]]))).toBe(true);
  expect(linesMatchTotal(r(100, [[106, 0]]))).toBe(false);
  expect(linesMatchTotal(r(100, [[95, 0]]))).toBe(true);
  expect(linesMatchTotal(r(100, [[94, 0]]))).toBe(false);
});

test('a €49.93 total allows 50 cents (1 %) over and no more', () => {
  expect(linesMatchTotal(r(4993, [[5043, 0]]))).toBe(true);
  expect(linesMatchTotal(r(4993, [[5044, 0]]))).toBe(false);
});

test('no items: only a zero total matches', () => {
  expect(linesMatchTotal(r(0, []))).toBe(true);
  expect(linesMatchTotal(r(500, []))).toBe(false);
});

test('a refund receipt (negative total and lines) is judged by the same tolerance', () => {
  expect(linesMatchTotal(r(-300, [[-300, 0]]))).toBe(true);
  expect(linesMatchTotal(r(-300, [[-306, 0]]))).toBe(false);
});
