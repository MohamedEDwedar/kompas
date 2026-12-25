import { addDays } from '@/lib/dateMath';
import { affordAnswer, type AffordPeriod, type AffordReady, type AffordRequest } from '../afford';
import type { AgendaPayment } from '../agenda';
import type { IncomeRow } from '../budget';
import { dueList, moneyAhead } from '../due';

// Both halves of the answer (amendments 0.1 and Task 2b). Cents; every figure is worked out by hand, the sum stands beside it.
const TODAY = '2026-09-13';
const pay = (label: string, day: string, amountCents: number | null): AgendaPayment => ({ key: `${label}:${day}`, source: 'fixed_cost', label, amountCents, day, target: { type: 'commitment', id: 1 } });
const SALARY: IncomeRow = { id: 1, amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true };
const P = (start: string, end: string, days: number, leftCents: number, ordinaryPerDayCents: number, takenOff: AffordPeriod['takenOff'] = []): AffordPeriod => ({ start, end, days, leftCents, ordinaryPerDayCents, takenOff });

// The demo on 13 September: Left to spend 309,30 for 11 days (28,12 a day, usually 30,71), and what comes after it.
const THIS = P('2026-08-24', '2026-09-23', 11, 30930, 3071, [{ label: 'Odido', amountCents: 2700 }]);
const NEXT = P('2026-09-24', '2026-10-23', 30, 74600, 2487);
const OCT = P('2026-10-24', '2026-11-23', 31, 105500, 3403);
const NOV = P('2026-11-24', '2026-12-23', 30, 105500, 3517);
const REST = (['12', '01', '02', '03', '04', '05', '06', '07', '08'] as const).map((m, i) => {
  const y = i === 0 ? 2026 : 2027, next = m === '12' ? '2027-01' : `2027-${String(Number(m) + 1).padStart(2, '0')}`;
  return P(`${y}-${m}-24`, `${next}-23`, 30, 105500, 3517);
});
const AHEAD = [NEXT, OCT, NOV, ...REST];
const DUE: AgendaPayment[] = [
  pay('Odido', '2026-09-15', 2700), pay('Rent', '2026-09-24', 115000), pay('Health insurance', '2026-09-28', 14200), pay('Klarna', '2026-09-28', 20600), pay('Energy', '2026-10-01', 14500),
  pay('Gym', '2026-10-01', 2900), pay('Car insurance', '2026-10-03', 6800), pay('Klarna', '2026-10-05', 10300), pay('Netflix', '2026-10-06', 1200),
];
interface Money { balance?: number | null; payments?: AgendaPayment[]; incomes?: IncomeRow[]; openCents?: number }
function view(o: Partial<Omit<AffordReady, 'money' | 'ready'>> & Money = {}): AffordReady {
  const { balance = 205255, payments = DUE, incomes = [SALARY], openCents, ...rest } = o;
  const target = rest.target ?? THIS, today = rest.today ?? TODAY;
  const now = target.start <= today ? target : THIS;
  return {
    ready: true, today, day: today, target, later: [NEXT, OCT, NOV], ahead: AHEAD, beyondDue: [], incomePendingCents: 0, payday: 24, buffer: null, balanceAsOf: '2026-09-12', unknown: [],
    money: balance == null ? null : moneyAhead({ payments, today, incomes, balanceNowCents: balance, perDayCents: Math.round(Math.max(0, now.leftCents) / now.days), periodEnd: now.end, nextPerDayCents: 3071, openCents }),
    ...rest,
  };
}
const ask = (cents: number, o: Parameters<typeof view>[0] = {}, r: Partial<AffordRequest> = {}) => affordAnswer(view(o), { yourCents: cents, fullCents: cents, ...r })!;

describe('the table of the amendments, on the demo', () => {
  test('120,00: yes, with the sum it stands on', () => {
    // 205255 - 12000 - 2700 = 190555; less the 18930 that is then left to spend = 171625 on the evening of 23 September
    expect(ask(12000)).toEqual({
      answer: 'yes', reason: 'fits', period: { start: '2026-08-24', end: '2026-09-23', isLater: false },
      sum: { leftCents: 30930, thisCents: 12000, remainingCents: 18930, days: 11, perDayAfterCents: 1720, usualPerDayCents: 3071 },
      fullCents: 12000, takenOff: [{ label: 'Odido', amountCents: 2700 }], short: null, fitsOn: null, plan: null, balance: 'known', balanceAsOf: '2026-09-12', unknown: [],
    });
  });
  test('140,39 is yes, 140,40 not yet: tight, on 24 September', () => {
    expect(ask(14039)).toMatchObject({ answer: 'yes', fitsOn: null });
    expect(ask(14040)).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2026-09-24', plan: null });
  });
  test('249,00: not yet, tight, 24 September; 350,00: not yet, below zero, 24 September', () => {
    expect(ask(24900)).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2026-09-24', short: null, sum: { remainingCents: 6030, perDayAfterCents: 548 } });
    expect(ask(35000)).toMatchObject({ answer: 'notYet', reason: 'below_zero', fitsOn: '2026-09-24', sum: { remainingCents: -4070, perDayAfterCents: 0 } }); // 746 - 350 = 396, 373,05 must stay
  });
  test('2.000,00: no, below zero, with a plan of five times 334 and once 330', () => {
    expect(ask(200000)).toMatchObject({ answer: 'no', reason: 'below_zero', fitsOn: null, plan: { perPeriodCents: 33400, periods: 6, lastCents: 33000, startsOn: '2026-09-24', readyOn: '2027-02-24' } });
  });
  test('40,00 left for 20 days: 20,00 is not yet, 2,00 (the amount of today) is yes', () => {
    const target = { ...THIS, days: 20, leftCents: 4000, ordinaryPerDayCents: 3100 };
    expect([ask(2000, { target }).answer, ask(200, { target }).answer]).toEqual(['notYet', 'yes']);
  });
  test('480,00 left on the last day: 350,00 is yes', () => {
    expect(ask(35000, { today: '2026-09-23', day: '2026-09-23', target: { ...THIS, days: 1, leftCents: 48000, ordinaryPerDayCents: 3100 } }).answer).toBe('yes');
  });
  test('Left to spend below zero: never yes, however full the accounts are', () => {
    for (const days of [11, 1, 0]) expect(ask(1000, { target: { ...THIS, days, leftCents: -5000 }, balance: 9000000 })).toMatchObject({ answer: 'notYet', reason: 'below_zero', fitsOn: '2026-09-24' });
  });
});

describe('the money check', () => {
  test('100,00 on the accounts, a thing of 120,00: the budget has it, the bank has not', () => {
    // 24 September: 10000 - 2700 - 11 x 2812 + 330000 - 115000 = 191368, and 12000 off that is fine
    expect(ask(12000, { balance: 10000 })).toMatchObject({ answer: 'notYet', reason: 'short', short: { day: TODAY, cents: 2000, beyondDueCents: 0 }, fitsOn: '2026-09-24' });
  });
  test('a shared thing: your 60,00 fits the budget, but all of the 120,00 is paid at the till, with 80,00 there', () => {
    expect(ask(6000, { balance: 8000 }, { fullCents: 12000 })).toMatchObject({ answer: 'notYet', reason: 'short', short: { day: TODAY, cents: 4000 }, fullCents: 12000, sum: { thisCents: 6000 } });
    expect(ask(6000, { balance: 8000 }).answer).toBe('notYet'); // 8000 - 6000 = 2000 today, less 2266 for the day: below zero on the 14th
    expect(ask(6000, { balance: 80000 }, { fullCents: 12000 }).answer).toBe('yes');
  });
  test('a yearly bill of 600,00 in three days, held as a reserve: the budget fits, the account is short on the day of the bill', () => {
    // 65000 - 10000 - 2700 (15 Sep) - 60000 - 3 days of 1903 (20930 / 11) = -13409
    expect(ask(10000, { balance: 65000, payments: [...DUE, pay('Water board', '2026-09-16', 60000)] })).toMatchObject({ answer: 'notYet', reason: 'short', short: { day: '2026-09-16', cents: 13409 } });
  });
  test('to the evening of the last day: what may still be spent that day must be there too', () => {
    const last = { today: '2026-09-23', day: '2026-09-23', target: { ...THIS, days: 1, leftCents: 3000, ordinaryPerDayCents: 3000 }, payments: [] };
    expect(ask(1000, { ...last, balance: 3000 }).answer).toBe('yes'); // 30,00 - 10,00 - 20,00 = 0
    expect(ask(1000, { ...last, balance: 2999 })).toMatchObject({ answer: 'notYet', reason: 'short', short: { day: '2026-09-23', cents: 1 } });
  });
  test('to the cent over the whole period: 11 days, the amount per day is not a whole number', () => {
    // 12000 + 2700 + 18930 = 33630 is all of it
    expect(ask(12000, { balance: 33630 }).answer).toBe('yes');
    expect(ask(12000, { balance: 33629 })).toMatchObject({ reason: 'short', short: { day: '2026-09-23', cents: 1 } });
  });
  test('a bill that has passed and is not booked, or a thing marked bought, is not there to spend', () => {
    expect(ask(12000, { balance: 33630 + 5000, openCents: 5000 }).answer).toBe('yes');
    expect(ask(12000, { balance: 33630 + 4999, openCents: 5000 }).reason).toBe('short');
  });
  test('a payment of the day itself counts, one of the first day of the next period does not', () => {
    expect(ask(12000, { balance: 33630, payments: [...DUE, pay('Today', TODAY, 1)] })).toMatchObject({ reason: 'short' });
    expect(ask(12000, { balance: 33630 }).answer).toBe('yes'); // the rent of the 24th is there, and so is the salary
  });
  test('an amount nobody knows takes nothing off', () => {
    expect(ask(12000, { balance: 33630, payments: [...DUE, pay('Water', '2026-09-20', null)] }).answer).toBe('yes');
  });
  test('the accounts would be short without the thing as well: not yet', () => {
    expect(ask(100, { balance: 1000 })).toMatchObject({ answer: 'notYet', reason: 'short' }); // Odido alone is 27,00
  });
  test('both halves fail: the budget is the reason, and the shortage is there to see', () => {
    expect(ask(24900, { balance: 10000 })).toMatchObject({ answer: 'notYet', reason: 'tight', short: { day: TODAY, cents: 14900 } });
  });
});

describe('a day further on', () => {
  test('Saturday in this period: the money is looked at from that day', () => {
    const o = { balance: 2000, incomes: [SALARY, { ...SALARY, id: 2, isPrimary: false, amountCents: 50000, dayOfMonth: 17 }] };
    expect(ask(12000, o)).toMatchObject({ answer: 'notYet', reason: 'short', short: { day: TODAY, cents: 10000 } });
    // on the 19th: 2000 + 50000 - 2700 - 12000 - 6 x 1721 = 26974; on the last evening 2000 + 50000 - 2700 - 12000 - 18930 = 18370
    expect(ask(12000, { ...o, day: '2026-09-19' }).answer).toBe('yes');
  });
  test('payday: the next period, and its income is there', () => {
    const o = { balance: 10000, day: '2026-09-24', target: NEXT, later: [OCT, NOV, REST[0]] };
    expect(ask(12000, o)).toMatchObject({ answer: 'yes', period: { start: '2026-09-24', end: '2026-10-23', isLater: true }, sum: { leftCents: 74600, days: 30 } });
    expect(ask(12000, { ...o, incomes: [] })).toMatchObject({ reason: 'short', short: { day: '2026-09-24' } });
  });
  test('it fits in none of the periods after the one that was asked: no; a plan still starts on the next payday', () => {
    const r = ask(200000, { day: '2026-12-01', target: NOV, later: REST.slice(0, 3) });
    expect(r).toMatchObject({ answer: 'no', plan: { startsOn: '2026-09-24', readyOn: '2027-02-24' } });
  });
});

describe('payday, and the income is not in (P-3)', () => {
  const day = '2026-09-24';
  const target = P(day, '2026-10-23', 30, 100000, 3333);
  const o = { today: day, day, target, later: [OCT, NOV, REST[0]], payments: [pay('Rent', '2026-10-01', 115000)], incomePendingCents: 330000 };
  test('without it the accounts are short, with it they are not: not yet, and no date', () => {
    // 200,00 - 150,00 - two days of 28,33 = -6,66 on the 26th. With the 3.300: 3.500 - 150 - 1.150 - 850 = 1.350 on the last evening
    expect(ask(15000, { ...o, balance: 20000 })).toMatchObject({ answer: 'notYet', reason: 'income_not_in', fitsOn: null, plan: null, short: { day: '2026-09-26', cents: 666 } });
  });
  test('the accounts can carry it without the income: yes', () => {
    expect(ask(15000, { ...o, balance: 300000 }).answer).toBe('yes'); // 3.000 - 150 - 1.150 - 850 = 850
  });
  test('short also with the income: a date only when it holds without that income', () => {
    // This period, with it: -2.500 + 3.300 - 150 - 1.150 - 850 = -1.350. Without it, on 24 November: -2.500 + 6.600 - 1.150 - 999,90 - 952,01 = 998,09,
    // less 150 and 905 is -56,91; on 24 December 3.300 - 921,30 more: 3.376,79 - 150 - 905 = 2.321,79.
    expect(ask(15000, { ...o, balance: -250000 })).toMatchObject({ answer: 'notYet', reason: 'short', fitsOn: '2026-12-24' });
    // -3.500, and a rent in every period. Without it 24 December has 76,79: less than the 150. With it 3.376,79 - 150 - 1.150 - 905 = 1.171,79.
    const rents = ['2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01'].map((d) => pay('Rent', d, 115000));
    expect(ask(15000, { ...o, balance: -350000, payments: rents })).toMatchObject({ answer: 'notYet', reason: 'income_not_in', fitsOn: null });
  });
  test('too much for every period is no, income or not', () => {
    expect(ask(900000, { ...o, balance: 20000 })).toMatchObject({ answer: 'no', reason: 'below_zero' });
  });
});

describe('no balance known (P-4)', () => {
  test('the budget alone answers, and says that it does', () => {
    expect(ask(12000, { balance: null, balanceAsOf: null })).toMatchObject({ answer: 'yes', balance: 'unknown', balanceAsOf: null, short: null });
    expect(ask(24900, { balance: null })).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2026-09-24', balance: 'unknown' });
    expect(ask(200000, { balance: null }).plan).toMatchObject({ periods: 6 });
  });
  test('no balance and an income that is not in: nothing says the money is there, so not yet', () => {
    expect(ask(12000, { balance: null, incomePendingCents: 330000 })).toMatchObject({ answer: 'notYet', reason: 'income_not_in', fitsOn: null });
  });
});

describe('what Due counts on and the account will not have', () => {
  test('the partner\'s half of a rent that you pay: 500 is yours, 1.000 leaves the account on the 20th', () => {
    const o = { balance: 90000, payments: [pay('Odido', '2026-09-15', 2700), pay('Rent', '2026-09-20', 50000)] };
    expect(ask(12000, o).answer).toBe('yes'); // by Due: 90000 - 12000 - 2700 - 50000 - 18930 = 6370
    // 90000 - 12000 - 2700 - 100000 - 7 days of 1721 = -36747
    expect(ask(12000, { ...o, beyondDue: [{ day: '2026-09-20', cents: 50000, returns: true }] })).toMatchObject({ answer: 'notYet', reason: 'short', short: { day: '2026-09-20', cents: 36747, beyondDueCents: 50000 } });
  });
  test('it comes back when you settle: in a later period only that period\'s own bills count', () => {
    const beyondDue = [{ day: '2026-09-20', cents: 5000000, returns: true }];
    expect(ask(12000, { beyondDue })).toMatchObject({ answer: 'notYet', reason: 'short', fitsOn: '2026-09-24' });
  });
  test('a second income that came early is in the balance: its payday brings nothing, now or later', () => {
    const o = { balance: 4000, incomes: [SALARY, { ...SALARY, id: 2, isPrimary: false, amountCents: 150000, dayOfMonth: 14 }] };
    expect(ask(3000, { ...o, day: '2026-09-14' }).answer).toBe('yes');
    expect(ask(3000, { ...o, day: '2026-09-14', beyondDue: [{ day: '2026-09-14', cents: 150000, returns: false }] })).toMatchObject({ reason: 'short', short: { beyondDueCents: 150000 } });
  });
});

describe('no, and the Buffer', () => {
  const buffer = (balanceCents: number, monthlyFixedCents = 183000) => ask(200000, { buffer: { balanceCents, monthlyFixedCents } }).reason;
  test('only when it holds a month of fixed costs now and would not after the 1.690,70 that is missing', () => {
    expect(buffer(200000)).toBe('buffer_low');
    expect(buffer(352070)).toBe('below_zero'); // 3.520,70 - 1.690,70 = 1.830,00: still a month
    expect(buffer(352069)).toBe('buffer_low');
    expect(buffer(96000)).toBe('below_zero'); // the demo: below a month already
    expect(buffer(200000, 0)).toBe('below_zero'); // no fixed costs known
  });
  test('never on a yes or a not yet', () => {
    expect(ask(24900, { buffer: { balanceCents: 183000, monthlyFixedCents: 183000 } }).reason).toBe('tight');
  });
});

describe('the saving plan and the money', () => {
  test('put aside for six periods, and the accounts can pay it on the last day; far below zero they cannot, and no plan is offered', () => {
    expect(ask(200000, { balance: 205255, payments: [] }).plan).not.toBeNull();
    expect(ask(200000, { balance: -30000000 })).toMatchObject({ answer: 'no', plan: null });
  });
  test('a shared thing: the plan saves your part, the till asks for all of it', () => {
    // Your part, 2.000, can be put aside; 60.000 cannot be paid from what comes in by then
    expect(ask(200000, {}, { fullCents: 6000000 })).toMatchObject({ answer: 'no', plan: null });
  });
  test('what was put aside for it comes off the budget, not off the till', () => {
    const o = { today: '2027-02-24', day: '2027-02-24', target: P('2027-02-24', '2027-03-23', 28, 72500, 3768), later: REST.slice(3, 6), ahead: REST.slice(3), payments: [] };
    expect(ask(200000, { ...o, balance: 280000 }, { savedCents: 200000 })).toMatchObject({ answer: 'yes', sum: { thisCents: 0, remainingCents: 72500 }, fullCents: 200000 }); // 2.800 - 2.000 - 725 = 75
    expect(ask(200000, { ...o, balance: 150000 }, { savedCents: 200000 })).toMatchObject({ reason: 'short', short: { day: '2027-02-24', cents: 50000 }, plan: null });
    expect(ask(200000, { ...o, balance: 280000 }, { savedCents: 167000 }).sum).toMatchObject({ thisCents: 33000, remainingCents: 39500 });
  });
});

test('no amount, none of your own, or one that makes no sense gives no answer', () => {
  const none = (r: AffordRequest) => affordAnswer(view(), r);
  for (const r of [{ yourCents: 0, fullCents: 0 }, { yourCents: 0, fullCents: 12000 }, { yourCents: -12000, fullCents: -12000 }, { yourCents: 12000, fullCents: 6000 }, { yourCents: NaN, fullCents: 12000 }, { yourCents: Infinity, fullCents: Infinity },
    { yourCents: 100.5, fullCents: 100.5 }, { yourCents: 100, fullCents: 100, savedCents: -1 }]) expect([r, none(r)]).toEqual([r, null]);
});

// The answer against the Due page itself: the thing is put on Due as one more payment, its cost out of the amount per day, and Due is read on every day.
test('generated households: yes only when no day of the period is below zero on Due, and a shortage is Due\'s own first one, on its day and to the cent', () => {
  let a = 20261225;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
  const wrong: unknown[] = [];
  const seen = { yes: 0, short: 0, evening: 0, budget: 0 };
  for (let n = 0; n < 2000; n++) {
    const target = P('2026-08-24', '2026-09-23', 11, int(-5000, 100000), int(0, 4000));
    const payments = Array.from({ length: int(0, 6) }, (_, i) => pay(`p${i}`, addDays(TODAY, int(0, 30)), int(1, 60000)));
    const incomes = [SALARY, { ...SALARY, id: 2, isPrimary: false, amountCents: int(1, 80000), dayOfMonth: int(1, 31) }];
    const received = int(0, 3) === 0 ? { incomeId: 2, until: addDays(TODAY, int(0, 3)) } : undefined;
    const openCents = int(0, 1) * int(0, 20000), balance = int(-20000, 250000), day = addDays(TODAY, int(0, 10));
    const yours = int(1, 40000), full = yours + int(0, 1) * int(0, 40000);
    const base = { today: TODAY, incomes, balanceNowCents: balance, openCents, received, periodEnd: '2026-09-23', nextPerDayCents: 3071 };
    const v: AffordReady = { ...view({ target, day }), money: moneyAhead({ ...base, payments, perDayCents: Math.round(Math.max(0, target.leftCents) / 11) }) };
    const r = affordAnswer(v, { yourCents: yours, fullCents: full })!;

    const rest = Math.max(0, target.leftCents - yours), rate = Math.round(rest / 11);
    const probes = Array.from({ length: 11 }, (_, i): AgendaPayment => ({ ...pay('~', addDays(TODAY, i), 0), source: 'yearly_cost' })); // a row on every day, after the others
    const rows = dueList({ ...base, payments: [...payments, pay('The thing', day, full), ...probes], perDayCents: rate, days: 10 }).filter((x) => x.label === '~');
    const first = rows.find((x) => x.day >= day && x.leftAfterCents! < 0);
    const evening = rows[10].leftAfterCents! + 10 * rate - rest;
    const short = first ? { day: first.day, cents: -first.leftAfterCents!, beyondDueCents: 0 } : evening < 0 ? { day: '2026-09-23', cents: -evening, beyondDueCents: 0 } : null;
    if (JSON.stringify(r.short) !== JSON.stringify(short) || (r.answer === 'yes' && short) || (r.reason === 'short' && !short)) wrong.push({ v, yours, full, got: r, short });
    seen[r.answer === 'yes' ? 'yes' : r.reason === 'short' ? (first ? 'short' : 'evening') : 'budget']++;
  }
  expect(wrong).toEqual([]);
  for (const [kind, times] of Object.entries(seen)) expect([kind, times > 2]).toEqual([kind, true]);
}, 60_000);
