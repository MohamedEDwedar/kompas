import { rankLeaks, leaksTotal } from '../leaks';

const L = [
  { key: 'cc', name: 'Coffee Company', visits: 9, medianCents: 420, totalCents: 3800, series: [3, 5, 4, 6, 7, 9], meta: '9 bezoeken · mediaan € 4,20' },
  { key: 'tb', name: 'Thuisbezorgd', visits: 3, medianCents: 1450, totalCents: 4400, series: [2, 1, 3, 2, 4, 3], meta: '3 bestellingen · mediaan € 14,50' },
];

test('ranks by total, sums', () => {
  expect(rankLeaks(L)[0].key).toBe('tb');
  expect(leaksTotal(L)).toBe(8200);
});

test('rankLeaks does not mutate its input', () => {
  const copy = [...L];
  rankLeaks(L);
  expect(L).toEqual(copy);
});

// Phase 3 Task 6: §11.10 leak detection over one cycle.
import { leaks, leakSeries } from '../leaks';
const m = (merchantKey: string, categoryKey: string, count: number, totalCents: number, medianCents: number) => ({ merchantKey, label: merchantKey, categoryKey, count, totalCents, medianCents });
test('coffee 9× at € 4,20 is a leak; a single € 168 AH visit is not; delivery 3× is a leak', () => {
  const out = leaks(
    [m('coffee company', 'koffie', 9, 3800, 420), m('albert heijn', 'boodschappen', 1, 16820, 16820), m('thuisbezorgd', 'bezorgd', 3, 4400, 1450), m('parkeren', 'vervoer', 8, 3600, 450)],
    [{ kind: 'snack', totalCents: 4000, receipts: 3 }, { kind: 'drink', totalCents: 3100, receipts: 3 }],
    54020,
  );
  expect(out.map((l) => l.id)).toEqual(['receipt-kinds', 'thuisbezorgd', 'coffee company', 'parkeren']);
  expect(out[0]).toMatchObject({ totalCents: 7100, meta: { receipts: 3, shareOfGroceriesBps: 1314 } });
});
test('a frequent merchant with a high median is not a leak', () => {
  expect(leaks([m('tankstation', 'vervoer', 8, 48000, 6000)], [], 0)).toEqual([]);
});
test('top 5 only, ordered by total', () => {
  const many = Array.from({ length: 8 }, (_, i) => m(`m${i}`, 'overig', 6, 1000 * (i + 1), 150));
  expect(leaks(many, [], 0)).toHaveLength(5);
  expect(leaks(many, [], 0)[0].id).toBe('m7');
});
test('leakSeries fills missing cycles with 0, oldest first', () => {
  const s = leakSeries([{ cycleStart: '2026-07-24', leaks: [{ id: 'x', label: 'x', totalCents: 500, kind: 'merchant', meta: { count: 6, medianCents: 80 } }] }, { cycleStart: '2026-08-24', leaks: [] }], 'x');
  expect(s).toEqual([500, 0]);
});

// Q5: the receipt-kinds line is inside the supermarket merchants' totals already, so the headline does not add it again.
test('leaksTotal leaves the receipt-kinds line out', () => {
  expect(leaksTotal([...L, { key: 'receipt-kinds', name: 'Snacks', visits: 3, medianCents: 100, totalCents: 7100, series: [] }])).toBe(8200);
});
