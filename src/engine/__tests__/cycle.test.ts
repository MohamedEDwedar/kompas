import { cycleFor } from '../cycle';

test('13 Sep with payday 24 → 24 Aug–23 Sep, 31 days, 21 elapsed, 11 left', () => {
  const c = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));
  expect(c).toEqual({ start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 21, left: 11, nextPayday: '2026-09-24' });
});

test('on payday the new cycle starts', () => {
  const c = cycleFor(24, new Date('2026-09-24T09:00:00+02:00'));
  expect(c.start).toBe('2026-09-24');
  expect(c.elapsed).toBe(1);
});

test('payday 31 in a 30-day month clamps', () => {
  const c = cycleFor(31, new Date('2026-05-05T12:00:00+02:00'));
  expect(c.start).toBe('2026-04-30');
});

test('cycle crossing the year boundary', () => {
  const c = cycleFor(24, new Date('2027-01-05T12:00:00+01:00'));
  expect(c.start).toBe('2026-12-24');
  expect(c.end).toBe('2027-01-23');
  expect(c.nextPayday).toBe('2027-01-24');
});

test('on the last day of the cycle', () => {
  const c = cycleFor(24, new Date('2026-09-23T12:00:00+02:00'));
  expect(c.elapsed).toBe(31);
  expect(c.left).toBe(1);
});
