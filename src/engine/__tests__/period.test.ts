// src/engine/__tests__/period.test.ts
import { customRange, periodFromLink, resolvePeriod, shiftPeriod, THIS_PERIOD, type PeriodEnv } from '../period';

const env: PeriodEnv = { payday: 24, today: '2026-09-13', firstBooking: '2026-01-05' };

test('this period: the payday period holding today, open, compared with the same days of the previous one', () => {
  const p = resolvePeriod(THIS_PERIOD, env);
  expect(p.window).toEqual({ start: '2026-08-24', end: '2026-09-23', days: 31 });
  expect(p.prev).toEqual({ start: '2026-07-24', end: '2026-08-23', days: 31 });
  expect(p.open).toBe(true);
  // day 21 of 31 today: the same 21 days of the previous period
  expect(p.compare).toEqual({ start: '2026-07-24', end: '2026-08-13', days: 21 });
  expect([p.canPrev, p.canNext]).toEqual([true, false]);
});

test('last period is closed and compares with the whole period before it', () => {
  const p = resolvePeriod({ kind: 'cycle', offset: -1 }, env);
  expect(p.window.start).toBe('2026-07-24');
  expect(p.open).toBe(false);
  expect(p.compare).toEqual(p.prev);
  expect(p.prev.start).toBe('2026-06-24');
  expect(p.canNext).toBe(true);
});

test('no payday: calendar months', () => {
  const p = resolvePeriod(THIS_PERIOD, { ...env, payday: null });
  expect(p.window).toEqual({ start: '2026-09-01', end: '2026-09-30', days: 30 });
  expect(p.prev.start).toBe('2026-08-01');
});

test('the previous arrow stops at the first booking', () => {
  const p = resolvePeriod({ kind: 'cycle', offset: -7 }, { ...env, firstBooking: '2026-02-10' });
  expect(p.window.start).toBe('2026-01-24');
  expect(p.canPrev).toBe(false);
});

test('an empty install: no first booking, no previous period to offer', () => {
  const p = resolvePeriod(THIS_PERIOD, { ...env, firstBooking: null });
  expect([p.canPrev, p.canNext]).toEqual([false, false]);
});

test('a custom range: its previous window is the equal-length range before it', () => {
  const p = resolvePeriod({ kind: 'range', from: '2026-09-01', to: '2026-09-10' }, env);
  expect(p.window).toEqual({ start: '2026-09-01', end: '2026-09-10', days: 10 });
  expect(p.prev).toEqual({ start: '2026-08-22', end: '2026-08-31', days: 10 });
  expect(p.open).toBe(false);
  expect(p.cycle.nextPayday).toBe('2026-09-11');
  expect(p.canNext).toBe(true);
});

test('a range given backwards is swapped; one reaching past today is open', () => {
  const swapped = resolvePeriod({ kind: 'range', from: '2026-09-10', to: '2026-09-01' }, env);
  expect(swapped.window.start).toBe('2026-09-01');
  const open = resolvePeriod({ kind: 'range', from: '2026-09-10', to: '2026-09-30' }, env);
  expect(open.open).toBe(true);
  expect(open.compare.days).toBe(4); // 10..13 Sep is 4 days so far
  expect(open.canNext).toBe(false);
});

test('shiftPeriod steps a period by one and a range by its own length, never past this period', () => {
  expect(shiftPeriod(THIS_PERIOD, -1)).toEqual({ kind: 'cycle', offset: -1 });
  expect(shiftPeriod({ kind: 'cycle', offset: -1 }, 1)).toEqual(THIS_PERIOD);
  expect(shiftPeriod(THIS_PERIOD, 1)).toEqual(THIS_PERIOD);
  expect(shiftPeriod({ kind: 'range', from: '2026-09-01', to: '2026-09-10' }, -1)).toEqual({ kind: 'range', from: '2026-08-22', to: '2026-08-31' });
});

test('a range counts its days left as cycle.ts does: today (or the last day) is in both elapsed and left', () => {
  const closed = resolvePeriod({ kind: 'range', from: '2026-09-01', to: '2026-09-10' }, env);
  expect([closed.cycle.days, closed.cycle.elapsed, closed.cycle.left]).toEqual([10, 10, 1]);
  const open = resolvePeriod({ kind: 'range', from: '2026-09-10', to: '2026-09-30' }, env);
  expect([open.cycle.days, open.cycle.elapsed, open.cycle.left]).toEqual([21, 4, 18]);
});

// `compares`: whether the history covers all the compared days. The arrow (canPrev) asks whether the previous window has any.
test('nothing is compared unless the whole compared window has history', () => {
  const at = (firstBooking: string | null) => resolvePeriod(THIS_PERIOD, { payday: 24, today: '2026-09-13', firstBooking });
  expect([at('2026-07-23').compares, at('2026-07-24').compares, at('2026-07-25').compares, at('2026-08-13').compares, at(null).compares]).toEqual([true, true, false, false, false]);
  // A closed period: history from 10 Jul has 14 of the 30 days before 24 Jul - 23 Aug.
  const closed = resolvePeriod({ kind: 'cycle', offset: -1 }, { payday: 24, today: '2026-09-13', firstBooking: '2026-07-10' });
  expect([closed.window.start, closed.compare.start, closed.compares, closed.canPrev]).toEqual(['2026-07-24', '2026-06-24', false, true]);
  expect(at('2026-08-14').canPrev).toBe(true); // the previous period can still be opened
});

test('a typed range: in order, never starting after today; ending by today only where asked', () => {
  expect(customRange('2026-09-10', '2026-09-02', '2026-09-13')).toEqual({ kind: 'range', from: '2026-09-02', to: '2026-09-10' });
  expect(customRange('2026-10-01', '2026-10-31', '2026-09-13')).toEqual({ kind: 'range', from: '2026-09-13', to: '2026-10-31' });
  expect(customRange('2026-12-01', '2026-10-01', '2026-09-13', true)).toEqual({ kind: 'range', from: '2026-09-13', to: '2026-09-13' });
});

describe('a link names a period by its first day', () => {
  const at = (value: string, o: Partial<PeriodEnv> = {}) => periodFromLink(value, { ...env, ...o });

  test('the current one, a closed one, and one whose salary came early since the link was made', () => {
    expect(at('current')).toEqual(THIS_PERIOD);
    expect(at('2026-08-24')).toEqual(THIS_PERIOD);
    expect(at('2026-07-24')).toEqual({ kind: 'cycle', offset: -1 });
    expect(at('2026-05-24')).toEqual({ kind: 'cycle', offset: -3 });
    expect(at('2026-07-24', { salaryDates: ['2026-07-22'] })).toEqual({ kind: 'cycle', offset: -1 });
    expect(at('2026-08-01', { payday: null })).toEqual({ kind: 'cycle', offset: -1 });
  });

  test('anything else is no period', () => {
    for (const bad of ['', 'last', '24-07-2026', '2026-7-24', '2026-13-40', '2026-02-31', '2026-10-24', '2020-01-24', '2026-07-24 or 1=1']) expect([bad, at(bad)]).toEqual([bad, null]);
    expect(at('2026-07-24', { firstBooking: null })).toBeNull();
  });
});
