import { addDays } from '@/lib/dateMath';
import type { IncomeRow } from '../budget';
import { EARLY_DAYS, savingDays, stillToCome, type Received } from '../incomeDay';

// K-12 (the review of known problems, part two: P-2 and P-3). Payday the 24th; 24 January 2027 is a Sunday, so the salary is booked on the Monday.
const salary: IncomeRow = { id: 1, amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true };
/** An income whose newest credit was on `day`; `credited`: a later payment of the same payer, of any amount. */
const seen = (day: string, credited = day): Received => ({ incomeId: 1, until: addDays(day, EARLY_DAYS), credited });

describe('an income that is not booked on its day is still to come, for five days (P-2)', () => {
  test.each<[name: string, today: string, received: Received | undefined, cents: number]>([
    ['the day before its payday: it counts on its day, as always', '2027-01-23', seen('2026-12-24'), 0],
    ['on the payday', '2027-01-24', seen('2026-12-24'), 300000],
    ['five days after it', '2027-01-29', seen('2026-12-24'), 300000],
    ['six days after it: nobody knows any more', '2027-01-30', seen('2026-12-24'), 0],
    ['booked on the day itself', '2027-01-24', seen('2027-01-24'), 0],
    ['booked a day late', '2027-01-26', seen('2027-01-25'), 0],
    ['booked ten days early', '2027-01-24', seen('2027-01-14'), 0],
    ['booked eleven days early: that was another one', '2027-01-24', seen('2027-01-13'), 300000],
    ['less than half of it came on the day: that is what there is', '2027-01-25', seen('2026-12-24', '2027-01-24'), 0],
    ['an expense claim came before the day', '2027-01-24', seen('2026-12-24', '2027-01-20'), 300000],
    ['typed by hand: the bank never saw it', '2027-01-24', undefined, 0],
    ['a payment like it that belongs to no income came on the day', '2027-01-25', { ...seen('2026-12-24'), unlinked: '2027-01-25' }, 0],
    ['such a payment ten days early', '2027-01-24', { ...seen('2026-12-24'), unlinked: '2027-01-14' }, 0],
    ['such a payment eleven days early: that was something else', '2027-01-24', { ...seen('2026-12-24'), unlinked: '2027-01-13' }, 300000],
  ])('%s', (_name, today, received, cents) => expect(stillToCome(salary, received, today)).toBe(cents));

  test('every four weeks, and the last day of a short month', () => {
    const weeks: IncomeRow = { ...salary, cadence: 'fourweekly', anchorDate: '2026-12-25', dayOfMonth: null };
    expect([stillToCome(weeks, seen('2026-12-25'), '2027-01-21'), stillToCome(weeks, seen('2026-12-25'), '2027-01-23')]).toEqual([0, 300000]);
    expect(stillToCome({ ...salary, dayOfMonth: 31 }, seen('2027-01-31'), '2027-03-01')).toBe(300000); // of 28 February
  });
});

describe('savings moved with a salary that came 4 to 10 days early are those of the new period (P-3)', () => {
  const cycle = { start: '2026-12-24', end: '2027-01-23' };
  test.each<[name: string, salaries: string[], days: { start: string; end: string }]>([
    ['the salary came on its day', ['2026-12-24'], cycle],
    ['nobody knows a salary', [], cycle],
    ['eight days early', ['2026-12-16'], { ...cycle, start: '2026-12-16' }],
    ['eleven days early: that was another one', ['2026-12-13'], cycle],
    ['the thirteenth month came first, and the salary on its day', ['2026-12-24', '2026-12-15'], cycle],
    ['the same, and the salary some days late', ['2026-12-28', '2026-12-15'], cycle],
    ['the next one is early: from that day on it is the next period\'s', ['2027-01-15', '2026-12-24'], { ...cycle, end: '2027-01-14' }],
    ['both are', ['2027-01-15', '2026-12-16'], { start: '2026-12-16', end: '2027-01-14' }],
  ])('%s', (_name, salaries, days) => expect(savingDays(cycle, salaries)).toEqual(days));

  test('a salary up to three days early starts the period itself: the same days', () => {
    expect(savingDays({ start: '2026-12-22', end: '2027-01-23' }, ['2026-12-22'])).toEqual({ start: '2026-12-22', end: '2027-01-23' });
  });
});
