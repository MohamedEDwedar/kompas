import { periodRange } from '../cycle';

// Final review M4: named months at the year end, in a leap year and a plain February.
const now = new Date('2026-10-03T12:00:00');
test.each([
  ['month:2026-12', '2026-12-01', '2026-12-31'],
  ['month:2028-02', '2028-02-01', '2028-02-29'],
  ['month:2026-02', '2026-02-01', '2026-02-28'],
  ['month:2026-01', '2026-01-01', '2026-01-31'],
] as const)('%s runs %s to %s', (p, from, to) => {
  expect(periodRange(p, 24, now)).toEqual({ from, to });
});

// A6: three months back clamps the day; 'this' follows the salary dates; `now` is the Amsterdam day, whatever the device zone.
test('months3 on 31 May starts on 28 Feb, not 3 Mar', () => {
  expect(periodRange('months3', 24, new Date('2026-05-31T12:00:00Z'))).toEqual({ from: '2026-02-28', to: '2026-05-31' });
});
test('this period follows an early salary date', () => {
  expect(periodRange('this', 24, new Date('2026-09-23T12:00:00Z'), ['2026-09-22'])?.from).toBe('2026-09-22');
});
test('23:30 UTC on 30 Sep is already 1 Oct in Amsterdam', () => {
  expect(periodRange('year', 24, new Date('2026-09-30T23:30:00Z'))?.to).toBe('2026-10-01');
});
