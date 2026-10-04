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
