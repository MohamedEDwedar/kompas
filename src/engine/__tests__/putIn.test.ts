import { cycleForDay } from '../cycle';
import { countedIn, likelyTerms, putIn, type PutInFacts } from '../putIn';

// What I put on a joint account counts as a fixed cost of mine (C8, rule 2 of the design with J-13): the agreed amount of each month, once. The table "the hard months, by hand": every row
// was worked out on paper first. Payday 24, agreed 900, due on the 25th, unless a row says otherwise. Oct is 24 Sep to 23 Oct, Nov 24 Oct to 23 Nov, Dec 24 Nov to 23 Dec, Jan 24 Dec to 23 Jan.
type Put = readonly [day: string, euros: number];
interface Case { put: Put[]; agreed?: number | null; due?: number; since?: string; until?: string; salaries?: string[]; own?: { day: string; marked?: string; euros: number }[]; skipped?: string[]; raise?: { from: string; euros?: number; due?: number } }
const SEP: Put = ['2026-09-25', 900], OCT: Put = ['2026-10-25', 900], NOV: Put = ['2026-11-25', 900];
const facts = (c: Case): PutInFacts => ({
  payday: 24, salaryDates: c.salaries, since: c.since ?? '2026-09-10', until: c.until, skipped: c.skipped,
  terms: c.agreed === null ? null : { amounts: [{ from: '2026-01-01', cents: (c.agreed ?? 900) * 100, dueDay: c.due ?? 25 }, ...(c.raise ? [{ from: c.raise.from, cents: (c.raise.euros ?? 900) * 100, dueDay: c.raise.due ?? c.due ?? 25 }] : [])] },
  transfers: c.put.map(([day, euros], id) => ({ id, day, cents: euros * 100 })),
  own: c.own?.map((o, id) => ({ id, day: o.day, marked: o.marked ?? o.day, cents: o.euros * 100 })),
});
const run = (c: Case) => putIn(facts(c), '2027-01-23');
const period = (day: string, salaries?: string[]) => cycleForDay(24, day, salaries);
/** What counts for me in Oct, Nov, Dec and Jan, in euros. */
const counts = (c: Case) => { const p = run(c); return ['2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01'].map((d) => countedIn(p, 24, period(d, c.salaries)) / 100); };
const month = (c: Case, due: string) => { const m = run(c).months.find((x) => x.due === due); return m && [m.inCents, m.missingCents, m.extraCents].map((x) => x / 100); };
const open = (c: Case) => run(c).open.map((o) => o.cents / 100);
const SHOES = [{ day: '2026-10-03', euros: 60 }];

describe('the hard months', () => {
  const rows: [string, Case, [number, number, number]][] = [
    ['on the day', { put: [SEP, OCT, NOV] }, [900, 900, 900]],
    ['25 October is a Sunday: booked on Monday', { put: [SEP, ['2026-10-26', 900], NOV] }, [900, 900, 900]],
    ['three days early, in the period before (D-1)', { put: [SEP, ['2026-10-22', 900], NOV] }, [900, 900, 900]],
    ['due on the 1st, put in with the salary on the 24th, eight days early (R-1)', { due: 1, put: [['2026-09-24', 900], ['2026-10-24', 900], ['2026-11-24', 900], ['2026-12-24', 900]] }, [900, 900, 900]],
    ['for 25 October on 12 November', { put: [SEP, ['2026-11-12', 900], NOV] }, [900, 900, 900]],
    ['for 25 October on 19 November, and 25 November as always (R-1)', { put: [SEP, ['2026-11-19', 900], NOV] }, [900, 900, 900]],
    ['450 and 450, the second on 9 October (D-2)', { put: [['2026-09-25', 450], ['2026-10-09', 450], OCT, NOV] }, [900, 900, 900]],
    ['450 and 450, the second on the 20th of the next month', { put: [['2026-09-25', 450], ['2026-10-20', 450], ['2026-10-25', 450], ['2026-11-20', 450], ['2026-11-25', 450], ['2026-12-20', 450]] }, [900, 900, 900]],
    ['700, the other 200 on 19 November, and 25 November as always', { put: [SEP, ['2026-10-25', 700], ['2026-11-19', 200], NOV] }, [900, 900, 900]],
    ['950 ten days early with the salary (E-1): the 50 counts on its day, and January is full', { salaries: ['2026-12-14'], put: [SEP, OCT, NOV, ['2026-12-15', 950]] }, [900, 900, 950]],
    ['800 in September, and 500 extra on 5 November: 100 of it closes September', { put: [['2026-09-25', 800], OCT, ['2026-11-05', 500], NOV] }, [900, 1300, 900]],
    ['from the 25th to the 20th, said on 10 November (E-2): what was put in on 25 October stays where it is', { raise: { from: '2026-11-10', due: 20 }, put: [SEP, OCT, ['2026-11-20', 900], ['2026-12-20', 900]] }, [900, 1800, 900]],
    ['from the 20th to the 25th, said on 10 November: nothing leaves my account in that period', { due: 20, raise: { from: '2026-11-10', due: 25 }, put: [['2026-09-20', 900], ['2026-10-20', 900], NOV, ['2026-12-25', 900]] }, [900, 0, 900]],
    ['from the 20th to the 25th, said on 22 November, when the 20th was in: not once more on the 25th', { due: 20, raise: { from: '2026-11-22', due: 25 }, put: [['2026-09-20', 900], ['2026-10-20', 900], ['2026-11-20', 900], ['2026-12-25', 900]] }, [900, 900, 0]],
    ['nothing is agreed and nothing is put in', { agreed: null, put: [] }, [0, 0, 0]],
    ['700 is agreed and nothing is put in', { agreed: 700, put: [] }, [700, 700, 700]],
    ['the salary ten days early, and put in with it (R-1)', { salaries: ['2026-12-14'], put: [SEP, OCT, NOV, ['2026-12-15', 900]] }, [900, 900, 900]],
    ['the salary of Saturday 24 October on Friday, and due on the 23rd (R-2)', { due: 23, salaries: ['2026-09-24', '2026-10-23', '2026-11-24'], put: [['2026-09-24', 900], ['2026-10-23', 900], ['2026-11-24', 900]] }, [900, 900, 900]],
    ['marked on 9 October, 900 was in', { since: '2026-10-09', put: [SEP, OCT, NOV] }, [900, 900, 900]],
    ['marked on 9 October, nothing in yet (R-3)', { since: '2026-10-09', put: [OCT, NOV] }, [0, 900, 900]],
    ['600 is in; 100 out and 100 back', { put: [['2026-09-25', 600], ['2026-10-05', -100], ['2026-10-08', 100], OCT, NOV] }, [900, 900, 900]],
    ['800 is in; 100 out and 100 back, which is just what is missing', { put: [['2026-09-25', 800], ['2026-10-05', -100], ['2026-10-08', 100], OCT, NOV] }, [900, 900, 900]],
    ['100 out on 20 October, back on 26 October', { put: [SEP, ['2026-10-20', -100], OCT, ['2026-10-26', 100], NOV] }, [800, 1000, 900]],
    ['100 out on 20 October, back on 24 October, before the monthly one', { put: [SEP, ['2026-10-20', -100], ['2026-10-24', 100], OCT, NOV] }, [800, 1000, 900]],
    ['900 in, and 900 back to me for a sofa that I paid (M-4)', { put: [SEP, ['2026-09-28', -900], OCT, NOV] }, [0, 900, 900]],
    ['900 back to me on 24 October, the monthly one the day after: that is no money coming back (M-4)', { put: [SEP, ['2026-10-24', -900], OCT, NOV] }, [900, 0, 900]],
    ['a first deposit of 2.000', { put: [['2026-09-25', 2000], OCT, NOV] }, [2000, 900, 900]],
    ['100 extra on 5 October', { put: [SEP, ['2026-10-05', 100], OCT, NOV] }, [1000, 900, 900]],
    ['100 extra, and out again', { put: [SEP, ['2026-10-05', 100], ['2026-10-08', -100], OCT, NOV] }, [900, 900, 900]],
    ['1.000 every month, 900 agreed', { put: [['2026-09-25', 1000], ['2026-10-25', 1000], ['2026-11-25', 1000]] }, [1000, 1000, 1000]],
    ['shoes of 60 only for me, 960 on 25 October', { own: SHOES, put: [SEP, ['2026-10-25', 960], NOV] }, [960, 900, 900]],
    ['… or 900, and 60 on 2 November', { own: SHOES, put: [SEP, OCT, ['2026-11-02', 60], NOV] }, [960, 900, 900]],
    ['… or 960 on 22 October', { own: SHOES, put: [SEP, ['2026-10-22', 960], NOV] }, [960, 900, 900]],
    ['… or 930 on 25 October', { own: SHOES, put: [SEP, ['2026-10-25', 930], NOV] }, [960, 900, 900]],
    ['… or 60 before the 900 is in', { own: SHOES, put: [['2026-10-06', 60], ['2026-10-07', 900], OCT, NOV] }, [960, 900, 900]],
    ['… or 960 with a salary ten days early', { own: [{ day: '2026-12-03', euros: 60 }], put: [SEP, OCT, NOV, ['2026-12-15', 960]] }, [900, 900, 960]],
    ['… marked only on 2 November, 60 back on 25 October', { own: [{ day: '2026-10-03', marked: '2026-11-02', euros: 60 }], put: [SEP, ['2026-10-25', 960], NOV] }, [900, 960, 900]],
    ['… marked only on 2 November, 60 back on 7 October', { own: [{ day: '2026-10-03', marked: '2026-11-02', euros: 60 }], put: [SEP, ['2026-10-07', 60], OCT, NOV] }, [960, 900, 900]],
  ];
  test.each(rows)('%s', (_name, c, expected) => {
    expect(counts(c).slice(0, 3)).toEqual(expected);
  });

  test('January after a salary and a transfer that were ten days early counts 900 too, and the month is full', () => {
    const c: Case = { salaries: ['2026-12-14'], put: [SEP, OCT, NOV, ['2026-12-15', 900]] };
    expect([counts(c)[3], month(c, '2026-11-25'), month(c, '2026-12-25')]).toEqual([900, [900, 0, 0], [900, 0, 0]]);
    const more: Case = { ...c, put: [SEP, OCT, NOV, ['2026-12-15', 950]] }; // E-1: 1.850 for the two together, not 2.750
    expect([counts(more)[3], month(more, '2026-11-25'), month(more, '2026-12-25')]).toEqual([900, [900, 0, 50], [900, 0, 0]]);
  });

  test('a payday at the end of the month and a due day just before it: one in every period, in February too (E-4)', () => {
    const of = (payday: number, dueDay: number) => {
      const p = putIn({ payday, since: '2027-01-01', terms: { amounts: [{ from: '2027-01-01', cents: 90000, dueDay }] }, transfers: [] }, '2027-06-30');
      return ['2027-02-10', '2027-03-10', '2027-04-10', '2027-05-10'].map((d) => countedIn(p, payday, cycleForDay(payday, d)) / 100);
    };
    for (const [payday, dueDay] of [[30, 29], [31, 30], [29, 28], [31, 31], [30, 1], [28, 28]]) expect([payday, dueDay, of(payday, dueDay)]).toEqual([payday, dueDay, [900, 900, 900, 900]]);
  });
});

describe('what each month is still waiting for', () => {
  test('half of it is in: the other half is missing, not the whole (M-3)', () => {
    expect(month({ put: [['2026-09-25', 450]] }, '2026-09-25')).toEqual([450, 450, 0]);
    expect(month({ put: [['2026-09-25', 450], ['2026-10-20', 450], ['2026-10-25', 450]] }, '2026-09-25')).toEqual([450, 450, 0]);
  });
  test('an extra belongs to the month in whose days it came', () => {
    expect([month({ put: [SEP, ['2026-10-05', 100]] }, '2026-09-25'), month({ put: [SEP, ['2026-10-05', 100]] }, '2026-10-25')]).toEqual([[900, 0, 100], [0, 900, 0]]);
  });
  test('what goes back for something of mine alone is no extra', () => {
    expect([month({ own: SHOES, put: [SEP, ['2026-10-25', 960]] }, '2026-10-25'), open({ own: SHOES, put: [SEP, ['2026-10-25', 960]] })]).toEqual([[900, 0, 0], [0]]);
  });
  test('no month from before the mark, unless something was put in for it', () => {
    expect(run({ since: '2026-10-09', put: [] }).months.map((m) => m.due)).toEqual(['2026-10-25', '2026-11-25', '2026-12-25']);
    expect(run({ since: '2026-10-09', put: [SEP] }).months[0].due).toBe('2026-09-25');
    expect(run({ since: '2026-10-25', put: [] }).months[0].due).toBe('2026-10-25'); // marked on the due day itself
  });
  test('nothing came for the first month, and then it did: that month does not go away', () => {
    expect(counts({ since: '2026-09-10', put: [OCT, NOV] })).toEqual([900, 900, 900, 900]);
  });
  test('"Leave it at that": the month counts what was put in, and waits for nothing', () => {
    const c: Case = { put: [SEP, ['2026-10-25', 200], NOV], skipped: ['2026-10-25'] };
    expect([counts(c).slice(0, 3), month(c, '2026-10-25')]).toEqual([[900, 200, 900], [200, 0, 0]]);
  });
  test('the agreed amount goes up: from the next due day', () => {
    expect(counts({ put: [SEP, OCT], raise: { from: '2026-11-25', euros: 1000 } }).slice(0, 3)).toEqual([900, 900, 1000]);
  });
  test('no longer joint from 9 December: the months before it stand, none comes after it', () => {
    const c: Case = { put: [SEP, OCT, NOV], until: '2026-12-09' };
    expect([counts(c), run(c).months.length]).toEqual([[900, 900, 900, 0], 3]);
  });
  test('no longer joint, and nothing was in for that month (E-3): it counts what is in, for nothing comes any more; what I move to it later is my own money', () => {
    expect(counts({ put: [SEP, OCT], until: '2026-12-09' })).toEqual([900, 900, 0, 0]);
    expect(counts({ put: [SEP, OCT, ['2026-11-25', 300]], until: '2026-12-09' })).toEqual([900, 900, 300, 0]);
    expect(counts({ put: [SEP, OCT, NOV, ['2026-12-25', 900]], until: '2026-12-09' })).toEqual([900, 900, 900, 0]);
    expect(counts({ put: [OCT, NOV], until: '2026-12-09' })).toEqual([900, 900, 900, 0]); // October was closed with 900 that had not come: it stays as it was seen
  });
  test('a due day of the 31st is the last day of a shorter month', () => {
    expect(run({ due: 31, put: [['2026-09-30', 900], ['2026-10-30', 900], ['2026-12-01', 900]] }).months.map((m) => [m.due, m.inCents / 100])).toEqual([['2026-09-30', 900], ['2026-10-31', 900], ['2026-11-30', 900], ['2026-12-31', 0]]);
  });
});

describe('what has to go back of what was only for me', () => {
  test.each<[string, Case, number[]]>([
    ['nothing yet', { own: SHOES, put: [SEP] }, [60]],
    ['40 above the agreed amount', { own: SHOES, put: [SEP, ['2026-10-07', 40]] }, [20]],
    ['100 above it: 60 is back and 40 is an extra', { own: SHOES, put: [SEP, ['2026-10-07', 100]] }, [0]],
    ['the oldest first', { own: [...SHOES, { day: '2026-10-04', euros: 30 }], put: [SEP, ['2026-10-07', 70]] }, [0, 20]],
    ['one of them to the cent: that one', { own: [...SHOES, { day: '2026-10-04', euros: 30 }], put: [SEP, ['2026-10-07', 30]] }, [60, 0]],
    ['all of them together to the cent', { own: [...SHOES, { day: '2026-10-04', euros: 30 }], put: [['2026-10-07', 90]] }, [0, 0]],
    ['an extra from before the payment is not for it', { own: SHOES, put: [SEP, ['2026-10-02', 60]] }, [60]],
    ['an extra of 100 from before the mark: that is asked, not taken', { own: [{ day: '2026-10-03', marked: '2026-10-07', euros: 60 }], put: [SEP, ['2026-10-05', 100]] }, [60]],
    ['… of exactly 60: by itself', { own: [{ day: '2026-10-03', marked: '2026-10-07', euros: 60 }], put: [SEP, ['2026-10-05', 60]] }, [0]],
    ['60 taken out before and put back: that was not for the shoes', { own: SHOES, put: [SEP, ['2026-10-04', -60], ['2026-10-07', 60]] }, [60]],
  ])('%s', (_name, c, expected) => { expect(open(c)).toEqual(expected); });

  test('put back or not: 60 once, in the period of the payment', () => {
    expect(counts({ own: SHOES, put: [SEP, OCT, NOV] }).slice(0, 3)).toEqual([960, 900, 900]);
    expect(counts({ own: SHOES, put: [SEP, ['2026-10-07', 100], OCT, NOV] }).slice(0, 3)).toEqual([1000, 900, 900]);
  });
});

describe('the amount was left empty (M-5)', () => {
  const likely = (put: Put[]) => { const t = likelyTerms(put.map(([day, euros]) => ({ day, cents: euros * 100 }))); return t && { day: t.amounts.at(-1)!.dueDay, amounts: t.amounts.map((a) => [a.from, a.cents / 100]) }; };
  const at = (t: ReturnType<typeof likely>, due: string) => t?.amounts.filter(([from]) => from <= due).at(-1)?.[1];

  test('the usual day moves over the payday (E-2): what was counted before that stays', () => {
    const put: Put[] = [['2026-08-22', 900], ['2026-09-22', 900], ['2026-10-22', 900], ['2026-11-25', 900], ['2026-12-25', 900], ['2027-01-25', 900]];
    const until = (day: string) => counts({ agreed: null, since: '2026-08-01', put: put.filter(([d]) => d <= day) });
    expect([until('2026-10-23')[0], until('2026-11-23').slice(0, 2), until('2026-12-23').slice(0, 3), until('2027-01-25')]).toEqual([900, [900, 900], [900, 900, 900], [900, 900, 900, 0]]); // 25 December's was for the 22nd
  });

  test('one transfer says nothing; two months do, from the month after', () => {
    expect(likely([['2026-09-25', 300]])).toBeNull();
    const t = likely([SEP, OCT]);
    expect([t?.day, at(t, '2026-09-25'), at(t, '2026-10-25'), at(t, '2026-11-25')]).toEqual([25, 0, 0, 900]);
  });
  test('the lower of the last two, so that an extra or a first deposit does not become the usual', () => {
    expect(at(likely([['2026-09-25', 2000], OCT]), '2026-11-25')).toBe(900);
    expect(at(likely([SEP, OCT, ['2026-11-25', 500]]), '2026-12-25')).toBe(500);
    expect(at(likely([['2026-09-25', 450], ['2026-10-09', 450], ['2026-10-25', 450], ['2026-11-09', 450]]), '2026-11-25')).toBe(900); // two halves
  });
  test('a month without a transfer is passed over, but not a quarter of a year without two', () => {
    const t = likely([['2026-07-25', 700], ['2026-08-25', 700]]);
    expect(['2026-09-25', '2026-10-25', '2026-11-25'].map((d) => at(t, d))).toEqual([700, 700, 0]);
  });
  test('the usual day is that of the largest transfer of each month; one that is early at Christmas does not move it', () => {
    expect(likely([SEP, ['2026-10-05', 100], ['2026-10-26', 900], NOV, ['2026-12-15', 900]])?.day).toBe(25);
    expect(likely([['2026-09-30', 900], ['2026-10-31', 900], ['2026-12-01', 900]])?.day).toBe(31);
  });
  test('it counts when it comes, and from the third month on as agreed; money that goes back is not in it', () => {
    expect(counts({ agreed: null, put: [SEP, OCT] })).toEqual([900, 900, 900, 900]);
    expect(counts({ agreed: null, put: [['2026-09-25', 300]] })).toEqual([300, 0, 0, 0]);
    expect(counts({ agreed: null, own: SHOES, put: [SEP, ['2026-10-25', 960]] })).toEqual([960, 900, 900, 900]);
  });
});

test('whatever is put in, taken out and bought: what counts is what left my account, what is still missing and what still has to go back', () => {
  let seed = 7;
  const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const from = Date.UTC(2026, 8, 24), day = (n: number) => new Date(from + n * 86_400_000).toISOString().slice(0, 10);
  for (let k = 0; k < 400; k++) {
    const sums = [900, 900, 900, 450, 450, 60, 100, 100, 200, 960, 1000];
    const put = Array.from({ length: next(9) }, (): Put => [day(next(100)), sums[next(sums.length)] * (next(4) ? 1 : -1)]);
    const own = Array.from({ length: next(3) }, () => { const d = next(80); return { day: day(d), marked: day(d + next(20)), euros: [60, 100, 30][next(3)] }; });
    const c: Case = { put, own, salaries: next(2) ? ['2026-10-23', '2026-11-21'] : undefined, due: [25, 1, 23][next(3)], ...(next(3) ? {} : { raise: { from: day(next(90)), due: [20, 25, 5][next(3)], euros: [900, 1000][next(2)] } }) };
    const p = run(c), all = ['2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01'].map((d) => countedIn(p, 24, period(d, c.salaries)));
    const before = p.months.filter((m) => m.due < '2026-09-24').reduce((a, m) => a + m.agreedCents, 0); // the due day of a month whose days had begun can lie in the period before
    const net = put.reduce((a, [, e]) => a + e * 100, 0), missing = p.months.filter((m) => m.due <= '2027-01-23').reduce((a, m) => a + m.missingCents, 0), left = p.open.reduce((a, o) => a + o.cents, 0);
    expect([k, all.reduce((a, x) => a + x, 0) + before]).toEqual([k, net + missing + left]);
    for (const o of p.open) expect(o.cents).toBeGreaterThanOrEqual(0);
    for (const m of p.months) expect(m.inCents + m.missingCents).toBe(m.agreedCents);
  }
});
