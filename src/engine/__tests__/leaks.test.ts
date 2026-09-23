import { rankLeaks, leaksTotal } from '../leaks';

const L = [
  { key: 'cc', name: 'Coffee Company', visits: 9, medianCents: 420, totalCents: 3800, series: [3, 5, 4, 6, 7, 9], metaNl: '9 bezoeken · mediaan € 4,20' },
  { key: 'tb', name: 'Thuisbezorgd', visits: 3, medianCents: 1450, totalCents: 4400, series: [2, 1, 3, 2, 4, 3], metaNl: '3 bestellingen · mediaan € 14,50' },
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
