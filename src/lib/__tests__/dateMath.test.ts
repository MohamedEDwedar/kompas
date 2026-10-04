import { nextOccurrence } from '@/data/repos/calendar';
import { periodOptions } from '@/components/sheets/TxFilter';
import { switchWindow } from '@/engine/contracts';
import { receiptPath } from '@/integrations/images/naming';
import { nextFirstOfMonth, amsterdamStartOf, amsterdamWindow, monthlyOn, monthsAgo, nextMonthlyOccurrence } from '../dateMath';
import { dayKey } from '@/services/sync/throttle';
import { historyCutoff } from '@/services/history';
import { cycleFor, cycleContaining } from '@/engine/cycle';
import { addDays } from '../dateMath';

test('monthlyOn clamps the day and rolls the year', () => {
  expect(monthlyOn(2026, 9, 31)).toBe('2026-09-30');
  expect(monthlyOn(2026, 2, 30)).toBe('2026-02-28');
  expect(monthlyOn(2028, 2, 30)).toBe('2028-02-29');
  expect(monthlyOn(2026, 13, 31)).toBe('2027-01-31');
  expect(monthlyOn(2026, 0, 15)).toBe('2025-12-15');
});

test('nextMonthlyOccurrence clamps (a due day 31 on 15 Sep is 30 Sep) and reads the Amsterdam day', () => {
  expect(nextMonthlyOccurrence(31, new Date('2026-09-15T12:00:00Z'))).toBe('2026-09-30');
  expect(nextMonthlyOccurrence(30, new Date('2026-01-31T12:00:00Z'))).toBe('2026-02-28');
  expect(nextMonthlyOccurrence(5, new Date('2026-09-15T12:00:00Z'))).toBe('2026-10-05');
  expect(nextMonthlyOccurrence(5, new Date('2026-09-30T22:30:00Z'))).toBe('2026-10-05'); // already 1 Oct in Amsterdam: the 5th is still ahead, not Nov
  expect(nextMonthlyOccurrence(1, new Date('2026-09-30T22:30:00Z'))).toBe('2026-10-01');
});

test('amsterdamStartOf and amsterdamWindow follow summer and winter time', () => {
  expect(amsterdamStartOf('2026-09-24')).toBe('2026-09-23T22:00:00.000Z');
  expect(amsterdamStartOf('2026-12-01')).toBe('2026-11-30T23:00:00.000Z');
  expect(amsterdamStartOf('2026-10-25')).toBe('2026-10-24T22:00:00.000Z'); // the clocks go back at 03:00 that night, midnight is still summer time
  expect(amsterdamWindow('2026-10-25', '2026-10-25')).toEqual({ from: '2026-10-24T22:00:00.000Z', to: '2026-10-25T23:00:00.000Z' });
});

test('monthsAgo clamps and history cutoffs use the Amsterdam day', () => {
  expect(monthsAgo(new Date('2026-03-31T12:00:00Z'), 1)).toBe('2026-02-28');
  expect(historyCutoff('1y', new Date('2028-02-29T12:00:00Z'))).toBe('2027-02-28');
  expect(historyCutoff('2y', new Date('2026-10-04T22:30:00Z'))).toBe('2024-10-05'); // 05 Oct 00:30 in Amsterdam
});

test('the bank cap day and the cycle roll over at Amsterdam midnight', () => {
  expect(dayKey(new Date('2026-10-04T22:30:00Z'))).toBe('2026-10-05');
  expect(cycleFor(25, new Date('2026-09-24T22:30:00Z')).start).toBe('2026-09-25');
  expect(cycleFor(25, new Date('2026-09-24T21:30:00Z')).start).toBe('2026-08-25');
});

test('the cycle before the current one never overflows a short month (Compare)', () => {
  const cycle = cycleFor(1, new Date('2026-03-31T10:00:00Z'));
  const prev = cycleContaining(1, addDays(cycle.start, -1));
  expect([prev.start, prev.end]).toEqual(['2026-02-01', '2026-02-28']);
});

// "What month is it" is the Amsterdam month: 20:00 on 31 Oct in UTC-10 is 06:00Z on 1 Nov, 1 Nov in Amsterdam. Jest cannot switch the
// device zone in-process; the gate also ran this file as TZ=Pacific/Honolulu (see the lane report).
describe('Amsterdam month, whatever the device zone', () => {
  const NOV1 = new Date('2026-11-01T06:00:00Z');

  test('calendar events, the Period month chips, the provision due date and the health-insurance window', () => {
    expect(nextOccurrence(11, NOV1)).toBe('2026-11-01');
    expect(periodOptions(25, NOV1, 'en', { months: 2 }).filter((o) => o.key.startsWith('month:')).map((o) => o.key)).toEqual(['month:2026-11', 'month:2026-10']);
    expect(nextFirstOfMonth(10, NOV1)).toBe('2027-10-01');
    expect(nextFirstOfMonth(11, new Date('2026-10-31T12:00:00Z'))).toBe('2026-11-01');
    expect(switchWindow('zorg', new Date('2026-12-31T23:30:00Z'))?.to).toBe('2027-12-31'); // already 1 Jan 2027 in Amsterdam
    expect(receiptPath(new Date('2026-12-31T23:30:00Z'), 'u')).toBe('receipts/2027/u.jpg');
  });
});
