import { addDays } from '@/lib/dateMath';
import type { CommitmentRow } from '../budget';
import { pot, type PotFacts, type PotPerson } from '../joint';

// The pot (C8, rule 3 of the joint account): is there enough on it until we put in again? The month of the design, worked out by hand: 200 on it before; on 25 September I put 900 on it and Sara
// 700, as every month; rent 990 on the 1st, energy 160 on the 5th, groceries 15 a day. The bank's balance is that of the evening before, unless a test says otherwise. Amounts in euros here.
type Euros = Record<string, number>;
interface Month {
  today: string; day?: string; perDay?: number; from?: string;
  /** What each of us put in in September, October and so on, when it is not 900 and 700 on the 25th. */
  mine?: Euros; hers?: Euros; terms?: PotPerson['terms'];
  /** Bills that the bank has not shown though their day is behind the balance. */
  unseen?: string[];
  spent?: Euros; more?: Partial<PotFacts>;
}
const ALWAYS = (euros: number, day = '25'): Euros => Object.fromEntries(['06', '07', '08'].map((m) => [`2026-${m}-${day}`, euros]));
const rows = (e: Euros) => Object.entries(e).map(([day, euros], id) => ({ id, day, cents: Math.round(euros * 100) }));
const days = (a: string, b: string): string[] => { const out: string[] = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; };
const BILLS = ['10', '11', '12'].flatMap((m) => [{ id: 1, label: 'Rent', day: `2026-${m}-01`, cents: 99000 }, { id: 2, label: 'Energy', day: `2026-${m}-05`, cents: 16000 }]);
const agreed = (dueDay: number) => ({ amounts: [{ from: '2026-01-01', cents: 90000, dueDay }] });
function facts(o: Month): PotFacts {
  const day = o.day ?? addDays(o.today, -1), from = o.from ?? '2026-06-25';
  const mine = { ...ALWAYS(900), ...(o.mine ?? { '2026-09-25': 900 }) }, hers = { ...ALWAYS(700), ...(o.hers ?? { '2026-09-25': 700 }) };
  // 15 a day all the time, or `perDay` from 24 September on; `spent`: something beside it.
  const spent = [...days(from, day).map((d, id) => ({ id, day: d, cents: (d >= '2026-09-24' ? o.perDay ?? 15 : 15) * 100 })), ...rows(o.spent ?? {})];
  const since24 = (list: { day: string; cents: number }[]) => list.filter((x) => x.day >= '2026-09-24' && x.day <= day).reduce((a, x) => a + x.cents, 0);
  const paid = BILLS.filter((b) => b.day <= day && !o.unseen?.includes(b.day));
  const cents = 20000 + since24(rows(mine)) + since24(rows(hers)) - since24(spent) - paid.reduce((a, b) => a + b.cents, 0);
  return {
    today: o.today, since: '2026-09-01', from, balance: { cents, day }, bills: BILLS.filter((b) => !paid.includes(b)), yearly: [], incomes: [], spent,
    people: [{ who: 'me', terms: o.terms === undefined ? agreed(25) : o.terms, transfers: rows(mine) }, { who: 'sara', terms: null, transfers: rows(hers) }],
    ...o.more,
  };
}
const of = (o: Month) => pot(facts(o));
const left = (o: Month) => { const p = of(o); return [p.leftCents, p.overCents].map((c) => (c == null ? null : c / 100)); };
const short = (o: Month) => { const p = of(o); return p.short && [p.short.day, p.short.cents / 100, p.rings]; };
const notIn = (o: Month) => of(o).notIn.map((n) => [n.who, n.day, n.cents / 100]);
const puts = (o: Month) => of(o).puts.map((p) => [p.who, p.due, p.inCents / 100, p.agreedCents == null ? null : p.agreedCents / 100]);

describe('as agreed', () => {
  test('26 September: 1.770 on it, 1.150 in bills', () => {
    const o = { today: '2026-09-26' };
    expect([facts(o).balance!.cents, left(o), short(o), of(o).until, of(o).perDayCents]).toEqual([177000, [620, 185], null, '2026-10-25', 1500]);
    expect(puts(o)).toEqual([['me', '2026-09-25', 900, 900], ['sara', '2026-09-25', 700, 700]]);
  });
  test('9 October: 425, and 185 is over on the 25th', () => {
    expect([left({ today: '2026-10-09' }), short({ today: '2026-10-09' }), notIn({ today: '2026-10-09' })]).toEqual([[425, 185], null, []]);
  });
  test('it looks 31 days ahead: next month\'s rent is covered by what we put in on the 25th', () => {
    expect(short({ today: '2026-10-09', more: { bills: [{ id: 3, label: 'Roof', day: '2026-11-08', cents: 160000 }] } })).toEqual(['2026-11-08', 25, false]); // 185 and 1.600 on the 25th, less 14 days of 15: 1.575 for a bill of 1.600
    expect(short({ today: '2026-10-07', more: { bills: [{ id: 3, label: 'Roof', day: '2026-11-08', cents: 160000 }] } })).toBeNull(); // 32 days away
  });
  test('the same on the other phone, where nobody typed what I put in', () => {
    const here = facts({ today: '2026-10-09' }), there = { ...here, people: [{ ...here.people[1], who: 'me' }, { ...here.people[0], who: 'sam', terms: null }] };
    const same = ({ leftCents, overCents, until, start, short: s, perDayCents }: ReturnType<typeof pot>) => ({ leftCents, overCents, until, start, s, perDayCents });
    expect(same(pot(there))).toEqual(same(pot(here)));
  });
});

describe('what we put in', () => {
  test('Sara puts in 500: 225 left, 15 short by the 25th, no bell; nothing more is expected of her', () => {
    const o = { today: '2026-10-09', hers: { '2026-09-25': 500 } };
    expect([left(o), short(o), notIn(o)]).toEqual([[225, -15], ['2026-10-25', 15, false], []]);
    expect(puts(o)[1]).toEqual(['sara', '2026-09-25', 500, 700]);
  });
  test('… and the month after my phone expects 500 of her', () => {
    expect(puts({ today: '2026-10-28', mine: { '2026-09-25': 900, '2026-10-26': 900 }, hers: { '2026-09-25': 500, '2026-10-26': 500 } })[1]).toEqual(['sara', '2026-10-25', 500, 500]);
  });
  test('100 extra from me: 525 left, 285 over', () => {
    const o = { today: '2026-10-09', mine: { '2026-09-25': 900, '2026-10-05': 100 } };
    expect([left(o), puts(o)[0]]).toEqual([[525, 285], ['me', '2026-09-25', 1000, 900]]);
  });
  test('mine is late: it counts as coming for seven days, with a line; the bell three days before the rent', () => {
    const o = (today: string): Month => ({ today, mine: {} });
    expect([facts(o('2026-09-26')).balance!.cents, left(o('2026-09-26')), short(o('2026-09-26')), notIn(o('2026-09-26'))]).toEqual([87000, [620, 185], null, [['me', '2026-09-25', 900]]]);
    expect(short(o('2026-09-27'))).toBeNull();
    expect(short(o('2026-09-28'))).toEqual(['2026-10-01', 195, true]);
    expect(notIn(o('2026-10-02'))).toEqual([['me', '2026-09-25', 900]]);
    expect([notIn(o('2026-10-03')), left(o('2026-10-03'))]).toEqual([[], [-385, -715]]); // counted on no more: 225 below zero on it, and energy of 160 to come
  });
  test('half of it is in: the other half is expected, not the whole again (M-3)', () => {
    const o = { today: '2026-09-26', mine: { '2026-09-25': 450 } };
    expect([left(o), notIn(o)]).toEqual([[620, 185], [['me', '2026-09-25', 450]]]);
  });
  test('early, on 22 October: it is on the account, but not in what is left until the 25th', () => {
    const o = { today: '2026-10-22', day: '2026-10-22', mine: { '2026-09-25': 900, '2026-10-22': 900 } };
    expect([left(o), puts(o)]).toEqual([[215, 185], [['me', '2026-09-25', 900, 900], ['me', '2026-10-25', 900, 900], ['sara', '2026-09-25', 700, 700]]]);
  });
  test('marked today and nothing agreed was put in yet: nothing is late (R-3)', () => {
    const o: Month = { today: '2026-10-09', mine: {}, more: { since: '2026-10-09' } };
    expect(notIn({ ...o, more: { ...o.more, people: [{ who: 'me', terms: agreed(25), transfers: [] }] } })).toEqual([]);
  });
  test('money that comes in on it every month from elsewhere is counted on (Minor 10)', () => {
    const o = { today: '2026-10-09', hers: { '2026-09-25': 500 }, more: { incomes: [{ day: '2026-10-20', cents: 30000 }] } };
    expect([left(o), short(o)]).toEqual([[525, 285], null]);
  });
});

describe('the pot\'s month (M-1)', () => {
  test('from the rows of the bank, not from the day that I typed', () => {
    const p = of({ today: '2026-10-09', terms: agreed(1) });
    expect([p.start, p.until]).toEqual(['2026-09-25', '2026-10-25']);
  });
  test('nor is my transfer expected on the day that I typed when it comes on another (E-7): the other phone does not know that day', () => {
    const bills = [{ id: 1, label: 'Rent', day: '2026-10-28', cents: 99000 }], here = facts({ today: '2026-10-09', terms: agreed(1), more: { bills } });
    const there = { ...here, people: here.people.map((p) => ({ ...p, terms: null })) };
    expect([pot(here).short, pot(here).puts.map((p) => p.due)]).toEqual([pot(there).short, pot(there).puts.map((p) => p.due)]);
    expect(pot(here).short).toBeNull();
  });
  test('Sara puts in on the 1st: her due day of each such month is the one that counts', () => {
    const o: Month = { today: '2026-10-09', hers: {} };
    const hers = rows({ '2026-07-01': 700, '2026-08-01': 700, '2026-09-01': 700, '2026-10-01': 700 });
    const p = pot({ ...facts(o), people: [facts(o).people[0], { who: 'sara', terms: null, transfers: hers }] });
    expect([p.start, p.puts.map((x) => [x.who, x.due, x.inCents])]).toEqual(['2026-09-25', [['me', '2026-09-25', 90000], ['sara', '2026-10-01', 70000]]]);
  });
  test('nothing was put in yet: the day that I typed, else the first of the month', () => {
    const none = (terms: PotPerson['terms']) => pot({ ...facts({ today: '2026-10-09' }), people: [{ who: 'me', terms, transfers: [] }] }).until;
    expect([none(agreed(25)), none(null)]).toEqual(['2026-10-25', '2026-11-01']);
  });
});

describe('no false alarm (D-7)', () => {
  const both = { mine: { '2026-09-25': 900 }, hers: { '2026-09-25': 700 } };
  test('25 October is a Sunday: on Sunday and Monday neither is in', () => {
    expect([left({ today: '2026-10-25', ...both }), short({ today: '2026-10-25', ...both }), notIn({ today: '2026-10-25', ...both })]).toEqual([[635, 170], null, [['me', '2026-10-25', 900], ['sara', '2026-10-25', 700]]]);
    expect([left({ today: '2026-10-26', ...both }), short({ today: '2026-10-26', ...both })]).toEqual([[620, 170], null]);
  });
  test('the balance is of Saturday and today is Tuesday, or even Thursday: the bank has said nothing about them yet', () => {
    expect([left({ today: '2026-10-27', day: '2026-10-24', ...both }), short({ today: '2026-10-27', day: '2026-10-24', ...both })]).toEqual([[605, 170], null]);
    expect(short({ today: '2026-10-29', day: '2026-10-24', ...both })).toBeNull();
  });
  test('Thursday with the balance of Wednesday: they are late, and the rent is three days away', () => {
    expect(short({ today: '2026-10-28', ...both })).toBeNull();
    expect(short({ today: '2026-10-29', ...both })).toEqual(['2026-11-01', 910, true]);
  });
  test('at Christmas, Easter and New Year nothing is booked (E-5): the transfer of Friday 25 December is there on Monday the 28th', () => {
    const f = { ...facts({ today: '2026-10-09' }), bills: [{ id: 1, label: 'Rent', day: '2026-12-28', cents: 99000 }], spent: [] };
    const rings = (today: string, balanceDay: string, bill: string, due: string) => {
      const day = Number(due.slice(8)), months = [1, 2, 3].map((n) => { const d = new Date(`${due}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 10); });
      return pot({ ...f, today, from: '2026-01-01', balance: { cents: 20000, day: balanceDay }, bills: [{ ...f.bills[0], day: bill }], people: [{ who: 'me', terms: agreed(day), transfers: months.map((d, id) => ({ id, day: d, cents: 90000 })) }] }).rings;
    };
    expect(rings('2026-12-27', '2026-12-26', '2026-12-28', '2026-12-25')).toBe(false);
    expect(rings('2026-12-30', '2026-12-29', '2027-01-01', '2026-12-25')).toBe(true); // the bank has shown the 29th, and it is not there
    expect(rings('2027-03-29', '2027-03-28', '2027-03-30', '2027-03-26')).toBe(false); // Good Friday; Tuesday is the first day after it
    expect(rings('2027-01-03', '2027-01-02', '2027-01-05', '2027-01-01')).toBe(false); // a Friday too: Monday the 4th
  });
  test('the rent on the 26th and the transfers on the 25th: no bell on the 23rd', () => {
    expect(short({ today: '2026-10-23', ...both, more: { bills: [{ id: 1, label: 'Rent', day: '2026-10-26', cents: 99000 }] } })).toBeNull();
  });
  test('Sara puts in on the day of the rent: a line, and no bell', () => {
    const o: Month = { today: '2026-10-29', mine: { '2026-09-25': 900, '2026-10-26': 900 }, hers: {} };
    const f = facts(o), hers = rows({ '2026-07-01': 700, '2026-08-01': 700, '2026-09-01': 700, '2026-10-01': 700 });
    const p = pot({ ...f, balance: { ...f.balance!, cents: f.balance!.cents + 70000 }, people: [f.people[0], { who: 'sara', terms: null, transfers: hers }] });
    expect([p.short, p.rings]).toEqual([{ day: '2026-11-01', cents: 1000, bill: true }, false]);
  });
  test('a bill of today that is not covered rings; one that is behind us is only a line', () => {
    const big = (day: string) => ({ bills: [{ id: 1, label: 'Rent', day, cents: 99000 }] });
    expect(short({ today: '2026-10-09', more: big('2026-10-09') })).toEqual(['2026-10-09', 565, true]);
    expect(short({ today: '2026-10-09', more: big('2026-10-07') })).toEqual(['2026-10-07', 565, false]);
  });
});

describe('it does not stay silent either (D-8)', () => {
  test('the balance is of 30 September and today is 5 October: the rent of the 1st was not seen', () => {
    const o = { today: '2026-10-05', day: '2026-09-30' };
    expect([facts(o).balance!.cents, left(o)]).toEqual([169500, [485, 185]]);
  });
  test('25 a day this month: 275 left, 125 short by the 25th', () => {
    const o = { today: '2026-10-09', perDay: 25 };
    expect([left(o), of(o).perDayCents, short(o)]).toEqual([[275, -125], 2500, ['2026-10-25', 125, false]]);
  });
  test('this month says something from its seventh day on, and a cheap one does not lower the usual', () => {
    expect(['2026-10-01', '2026-10-02'].map((today) => of({ today, perDay: 25 }).perDayCents)).toEqual([1500, 2500]);
    expect(of({ today: '2026-10-09', perDay: 10 }).perDayCents).toBe(1500);
  });
  test('one big purchase is no pace: a sofa of 1.000, with 1.000 put in for it', () => {
    const o = { today: '2026-10-09', spent: { '2026-10-03': 1000 }, mine: { '2026-09-25': 900, '2026-10-02': 1000 } };
    expect([left(o), of(o).perDayCents]).toEqual([[425, 185], 1500]);
    expect(of({ today: '2026-10-09', spent: { '2026-10-03': 140 } }).perDayCents).toBe(2500); // the shopping of a week is
    expect(of({ today: '2026-10-09', spent: { '2026-10-03': 280, '2026-10-06': 280 } }).perDayCents).toBe(3500); // and so is the second one
  });
  test('money that one of us takes out every month belongs to the usual; taken out once it is no pace', () => {
    const out = (e: Euros) => rows(e).map((x) => ({ ...x, moved: true }));
    const at = (e: Euros) => { const f = facts({ today: '2026-10-09' }); return pot({ ...f, spent: [...f.spent, ...out(e)] }).perDayCents; };
    expect(at({ '2026-10-05': 140 })).toBe(1500);
    expect(at({ '2026-07-05': 300, '2026-08-05': 310, '2026-09-05': 310, '2026-10-05': 300 })).toBe(2500); // 10 a day more, in each of the three months
  });
  test('the usual is the middle one of the last three months', () => {
    expect(of({ today: '2026-09-26', spent: { '2026-08-30': 900 } }).perDayCents).toBe(1500);
    expect(of({ today: '2026-09-26', spent: { '2026-07-30': 310, '2026-08-30': 620 } }).perDayCents).toBe(2500);
  });
  test('without a whole month behind us there is no "enough": only what is left after the bills', () => {
    const o = { today: '2026-09-26', from: '2026-09-20' };
    expect([left(o), of(o).perDayCents, short(o)]).toEqual([[620, null], null, null]);
    expect(short({ ...o, today: '2026-09-28', mine: {} })).toEqual(['2026-10-01', 150, true]); // 840, and nothing known of a day
  });
  test('in the first month, with nothing usual to go by, the sofa is left out when it is more than half of all (E-6)', () => {
    const o = { today: '2026-10-09', from: '2026-09-20' };
    expect([of(o).perDayCents, of({ ...o, spent: { '2026-10-03': 1000 } }).perDayCents]).toEqual([1500, 1500]);
    expect(of({ ...o, spent: { '2026-10-03': 140 } }).perDayCents).toBe(2500);
  });
  test('a balance of eight days old, or none: no figure and no bell; a week is still good', () => {
    expect(left({ today: '2026-10-09', day: '2026-10-02' })).toEqual([425, 185]);
    expect([left({ today: '2026-10-09', day: '2026-10-01' }), short({ today: '2026-10-09', day: '2026-10-01' })]).toEqual([[null, null], null]);
    expect([left({ today: '2026-10-09', more: { balance: null } }), of({ today: '2026-10-09', more: { balance: null } }).until]).toEqual([[null, null], '2026-10-25']);
  });
});

describe('yearly bills are kept back (D-8)', () => {
  const yearly = (o: Partial<CommitmentRow> = {}): CommitmentRow => ({ id: 9, label: 'Tax', amountCents: 60000, cadence: 'yearly', dueDay: 1, dueMonth: 6, categoryKey: 'housing', reserveSince: '2026-02-01', ...o });
  const kept = (today: string, c: CommitmentRow, since = '2026-10-09') => of({ today, more: { since, yearly: [c] } }).keptCents / 100;
  test('from the month of the mark on, not from when I set it aside on my own accounts (M-2)', () => {
    const o = { today: '2026-10-09', more: { since: '2026-10-09', yearly: [yearly()] } };
    expect([kept('2026-10-09', yearly()), left(o)]).toEqual([50, [375, 135]]);
    expect(['2026-11-09', '2027-05-20', '2027-05-26', '2027-06-10', '2027-06-26'].map((d) => kept(d, yearly()))).toEqual([100, 400, 0, 0, 50]);
  });
  test('1.200 a year: 100 a month; a quarterly one a third; one of later than the mark from then on; the owner\'s own amount', () => {
    expect(kept('2026-10-09', yearly({ amountCents: 120000 }))).toBe(100);
    expect(kept('2026-11-09', yearly({ amountCents: 30000, cadence: 'quarterly', dueMonth: 1 }))).toBe(200);
    expect(kept('2027-01-09', yearly({ reserveSince: '2026-12-30' }))).toBe(50);
    expect(kept('2026-11-09', yearly({ reserveCents: 2000 }))).toBe(40);
  });
  test('it is not enough when only that money is left, and the bell does not ring for it', () => {
    const o = { today: '2026-10-09', hers: { '2026-09-25': 700 }, more: { since: '2026-10-09', yearly: [yearly({ amountCents: 300000 })] } };
    expect([left(o), short(o)]).toEqual([[175, -65], ['2026-10-25', 65, false]]);
    const rent = { today: '2026-10-09', more: { since: '2026-10-09', yearly: [yearly({ amountCents: 300000 })], bills: [{ id: 1, label: 'Rent', day: '2026-10-10', cents: 40000 }] } };
    expect(short(rent)).toEqual(['2026-10-10', 240, false]); // 425 − 15 − 400 is really there
  });
  test('paid a few days early, before the month of the pot in which it is due: nothing is kept back for it any more (E-8)', () => {
    const at = (debitDays?: string[]) => pot({ today: '2027-05-23', since: '2026-10-09', from: '2027-01-01', balance: { cents: 65000, day: '2027-05-22' }, bills: [], yearly: [{ ...yearly(), debitDays }], incomes: [], spent: [], people: [{ who: 'me', terms: agreed(25), transfers: [] }] }).keptCents;
    expect([at(), at(['2027-05-21']), at(['2026-06-01'])]).toEqual([40000, 0, 40000]);
  });
  test('when the bill itself comes, what was kept is there for it', () => {
    const p = pot({
      today: '2027-05-20', since: '2026-10-09', from: '2027-01-01', balance: { cents: 65000, day: '2027-05-19' }, bills: [{ id: 9, label: 'Tax', day: '2027-06-01', cents: 60000 }],
      yearly: [yearly()], incomes: [], spent: [], people: [],
    });
    expect([p.keptCents, p.leftCents, p.short]).toEqual([40000, 25000, null]);
  });
});
