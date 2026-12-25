import { ofWhichAccount, paysToo, type SeriesRow } from '../jointCost';

// One firm, two kinds of account (C8, J-3): what a joint account pays and what my own pays are two things, unless the one took over from the other.
let n = 0;
const row = (day: string, euros: number, joint = false): SeriesRow => ({ id: ++n, day, cents: euros * 100, joint });
const rent = { cents: 99000, cadence: 'monthly' }, own = (...days: string[]) => days.map((d) => row(d, 990)), joint = (...days: string[]) => days.map((d) => row(d, 990, true));

describe('a payment from the other account: is it this cost all the same?', () => {
  const pays = (rows: SeriesRow[], r: SeriesRow, of = rent) => paysToo('commitment', of, rows, r);
  test('it took over from it, a month later', () => expect(pays(own('2026-09-01', '2026-10-01'), row('2026-11-01', 990, true))).toBe(true));
  test('and back again', () => expect(pays([...own('2026-10-01'), ...joint('2026-11-01', '2026-12-01')], row('2027-01-01', 990))).toBe(true));
  test('it paid one bill in between', () => expect(pays(own('2026-08-01', '2026-10-01'), row('2026-09-01', 990, true))).toBe(true));
  test('both paid in that month: two things', () => expect(pays(own('2026-10-01'), row('2026-10-15', 990, true))).toBe(false));
  test('another amount: not while mine can still be paid, but it is once mine has missed a bill', () => {
    expect(pays(own('2026-10-01'), row('2026-11-01', 1200, true))).toBe(false);
    expect(pays(own('2026-10-01'), row('2026-12-01', 1200, true))).toBe(true);
    expect(pays(own('2026-10-01'), row('2026-11-01', 1100, true))).toBe(true); // within 15 percent: the rent went up
  });
  test('nothing was ever paid for it', () => expect(pays([], row('2026-11-01', 1200, true))).toBe(true));
  test('a yearly one', () => {
    const tax = { cents: 60000, cadence: 'yearly' }, last = [row('2025-06-01', 600)];
    expect([pays(last, row('2026-06-03', 640, true), tax), pays(last, row('2025-10-01', 600, true), tax), pays(last, row('2026-06-03', 800, true), tax)]).toEqual([true, false, false]);
  });
  test('money that comes in is the same only for the same amount, however long ago', () => {
    const hers = { cents: 70000, cadence: 'monthly' }, rows = [row('2026-09-25', 700, true)];
    expect(paysToo('income', hers, rows, row('2026-12-03', 50))).toBe(false);
    expect(paysToo('income', hers, rows, row('2026-12-25', 700))).toBe(true);
    expect([paysToo('income', hers, [], row('2026-12-25', 50)), paysToo('income', hers, [], row('2026-12-25', 700))]).toEqual([false, true]);
  });
});

describe('an account is marked: whose is what was found before that?', () => {
  const of = (kind: 'commitment' | 'income', s: typeof rent, rows: SeriesRow[]) => { const r = ofWhichAccount(kind, s, rows); return [r.joint, rows.filter((x) => r.leave.includes(x.id)).map((x) => [x.day, x.cents / 100])]; };
  test('all of it, or the last of it', () => {
    expect(of('commitment', rent, joint('2026-09-01', '2026-10-01'))).toEqual([true, []]);
    expect(of('commitment', rent, [...own('2026-09-01'), ...joint('2026-10-01')])).toEqual([true, []]);
    expect(of('commitment', rent, [...joint('2026-09-01'), ...own('2026-10-01')])).toEqual([false, []]);
  });
  test('20 from me and 45 from the joint one, taken for one cost: the amount says which', () => {
    const both = [row('2026-08-28', 45, true), row('2026-09-05', 20), row('2026-09-28', 45, true), row('2026-10-05', 20)];
    expect(of('commitment', { cents: 2000, cadence: 'monthly' }, both)).toEqual([false, [['2026-08-28', 45], ['2026-09-28', 45]]]);
    expect(of('commitment', { cents: 4500, cadence: 'monthly' }, both)).toEqual([true, [['2026-09-05', 20], ['2026-10-05', 20]]]);
  });
  test('her 700 a month on the joint account, and 50 to me now and then', () => {
    const rows = [row('2026-08-03', 50), row('2026-08-25', 700, true), row('2026-09-25', 700, true), row('2026-10-12', 50)];
    expect(of('income', { cents: 70000, cadence: 'monthly' }, rows)).toEqual([true, [['2026-08-03', 50], ['2026-10-12', 50]]]);
  });
});
