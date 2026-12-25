import { addDays, monthlyOn } from '@/lib/dateMath';
import { cycleFor, cycleContaining, periodRange } from '../cycle';

test('13 Sep with payday 24 → 24 Aug–23 Sep, 31 days, 21 elapsed, 11 left', () => {
  const c = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));
  expect(c).toEqual({ start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 21, left: 11, nextPayday: '2026-09-24', source: 'payday' });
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

// Phase 3 Task 1: salary-date snapping (§11.1), February clamping, calendar fallback.
const at = (iso: string) => new Date(`${iso}T12:00:00+02:00`);
test('weekend payday: salary credited Friday 23 Oct starts the cycle on the 23rd', () => {
  const c = cycleFor(24, at('2026-10-30'), ['2026-10-23', '2026-09-24']);
  expect(c.start).toBe('2026-10-23');
  expect(c.nextPayday).toBe('2026-11-24');
  expect(c.days).toBe(32);
  expect(c.source).toBe('payday');
});
test('an early salary also ends the previous cycle the day before it', () => {
  const c = cycleFor(24, at('2026-10-20'), ['2026-10-23', '2026-09-24']);
  expect(c.start).toBe('2026-09-24');
  expect(c.nextPayday).toBe('2026-10-23');
  expect(c.end).toBe('2026-10-22');
});
test('a salary date outside D−3..D is ignored', () => {
  expect(cycleFor(24, at('2026-10-30'), ['2026-10-15']).start).toBe('2026-10-24');
});
test('February: payday 31 clamps to 28 Feb 2027 and 29 Feb 2028', () => {
  expect(cycleFor(31, at('2027-03-05')).start).toBe('2027-02-28');
  expect(cycleFor(31, at('2028-03-05')).start).toBe('2028-02-29');
  expect(cycleFor(31, at('2027-02-10')).start).toBe('2027-01-31');
});
test('no payday: the calendar month', () => {
  expect(cycleFor(null, at('2026-09-13'))).toMatchObject({ start: '2026-09-01', end: '2026-09-30', days: 30, elapsed: 13, left: 18, source: 'calendar' });
});
test('mid-cycle payday change recomputes from the new day', () => {
  expect(cycleFor(25, at('2026-09-13')).start).toBe('2026-08-25');
  expect(cycleFor(10, at('2026-09-13')).start).toBe('2026-09-10');
});
test('cycleContaining gives the cycle around a past date', () => {
  expect(cycleContaining(24, '2026-07-02')).toMatchObject({ start: '2026-06-24', end: '2026-07-23' });
});

// Transactions' Period chip: each choice's days; without a payday the periods are calendar months.
test('periodRange: this and last period follow the payday, the rest the calendar', () => {
  const now = new Date('2026-09-13T12:00:00+02:00');
  expect(periodRange('this', 24, now)).toEqual({ from: '2026-08-24', to: '2026-09-23' });
  expect(periodRange('last', 24, now)).toEqual({ from: '2026-07-24', to: '2026-08-23' });
  expect(periodRange('last', null, now)).toEqual({ from: '2026-08-01', to: '2026-08-31' });
  expect(periodRange('months3', 24, now)).toEqual({ from: '2026-06-13', to: '2026-09-13' });
  expect(periodRange('year', 24, now)).toEqual({ from: '2026-01-01', to: '2026-09-13' });
  expect(periodRange('all', 24, now)).toBeNull();
});

test('periodRange: this and last follow the salary dates; three months clamps the day; now is the Amsterdam day', () => {
  const now = new Date('2026-09-13T12:00:00+02:00');
  expect(periodRange('this', 24, now, ['2026-08-22'])).toEqual({ from: '2026-08-22', to: '2026-09-23' });
  expect(periodRange('last', 24, now, ['2026-08-22'])).toEqual({ from: '2026-07-24', to: '2026-08-21' });
  expect(periodRange('months3', 24, new Date('2026-05-31T12:00:00+02:00'))).toEqual({ from: '2026-02-28', to: '2026-05-31' });
  // 00:30 on 1 June in Amsterdam is still 31 May in UTC.
  expect(periodRange('months3', 24, new Date('2026-05-31T22:30:00Z'))).toEqual({ from: '2026-03-01', to: '2026-06-01' });
});

test('a named month is its calendar days', () => {
  expect(periodRange('month:2026-06', 24, new Date('2026-10-03T12:00:00'))).toEqual({ from: '2026-06-01', to: '2026-06-30' });
});

// A payday on day 1 to 3 whose salary comes in the month before: the period is the payday's, whatever month it started in.
describe('a payday on day 1 to 3, paid early', () => {
  const salary = ['2026-10-30', '2026-10-01', '2026-09-01']; // 1 Nov 2026 is a Sunday
  test.each([
    ['2026-10-29', '2026-10-01', '2026-10-29', 29, 29, 1],
    ['2026-10-30', '2026-10-30', '2026-11-30', 32, 1, 32],
    ['2026-10-31', '2026-10-30', '2026-11-30', 32, 2, 31],
    ['2026-11-01', '2026-10-30', '2026-11-30', 32, 3, 30],
    ['2026-11-20', '2026-10-30', '2026-11-30', 32, 22, 11],
    ['2026-11-30', '2026-10-30', '2026-11-30', 32, 32, 1],
    ['2026-12-01', '2026-12-01', '2026-12-31', 31, 1, 31],
  ])('%s is in %s to %s', (day, start, end, days, elapsed, left) => {
    expect(cycleContaining(1, day, salary)).toMatchObject({ start, end, days, elapsed, left });
  });

  test('every day is in one period, and the periods join up: any payday, salaries up to 3 days early, two years', () => {
    const wrong: string[] = [];
    for (let payday = 1; payday <= 31; payday++) {
      const early = Array.from({ length: 27 }, (_, m) => addDays(monthlyOn(2026, m, payday), -((m * 7 + payday) % 4))).reverse();
      let before = cycleContaining(payday, '2026-01-31', early);
      for (let day = '2026-02-01'; day < '2028-02-01'; day = addDays(day, 1)) {
        const c = cycleContaining(payday, day, early);
        const joined = c.start === before.start ? c.end === before.end : c.start === day && before.end === addDays(day, -1);
        if (!(joined && c.start <= day && day <= c.end && c.days >= 25 && c.days <= 35 && c.elapsed + c.left === c.days + 1)) wrong.push(`${payday}: ${day} in ${c.start} to ${c.end}`);
        before = c;
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });
});
