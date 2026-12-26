import { monthly } from '@/test-utils/cycleInputs';
import { addDays } from '@/lib/dateMath';
import { buildAgenda } from '../agenda';
import { commitmentPayments, liabilityPayments, reminderPayments } from '../agendaPayments';
import { incomeBetween, type CommitmentRow, type IncomeRow } from '../budget';
import { DUE_DAYS, dueList, leftAfterOn, moneyAhead, ordinaryPerDayCents } from '../due';
import type { LiabilityFacts } from '../outstanding';

const TODAY = '2026-09-13';
const cycle = { start: '2026-08-24', end: '2026-09-23' };
const huur = { ...monthly(1, 'Huur', 100000, 24), certain: true };
const gym = { ...monthly(2, 'Sport', 2900, 1), endDate: '2026-10-15', noticeDays: 30, certain: true };
const netflix = { ...monthly(3, 'Netflix', 1200, 6), certain: false };
const klarna: LiabilityFacts = { id: 9, label: 'Klarna', balanceKnown: true, balanceCents: 20600, instalmentCents: 10300, dueDay: 5, schedule: [{ merchant: '', due: '2026-10-05', amountCents: 10300 }, { merchant: '', due: '2026-11-05', amountCents: 10300 }] };
const income = (o: Partial<IncomeRow>): IncomeRow => ({ id: 1, amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true, ...o });

interface Setup { commitments?: CommitmentRow[]; paid?: [number, string][]; liabilities?: LiabilityFacts[]; incomes?: IncomeRow[]; balance?: number | null; perDay?: number; days?: number }
// The payments the Agenda is built from (90 days of them), and what Due makes of them.
function setup(o: Setup) {
  const to = addDays(TODAY, 90);
  const payments = [
    ...commitmentPayments({ commitments: o.commitments ?? [], paidIds: new Set((o.paid ?? []).map(([id]) => id)), debitDays: new Map((o.paid ?? []).map(([id, day]) => [id, [day]])), cycle, today: TODAY, to }),
    ...liabilityPayments(o.liabilities ?? [], TODAY, to),
    ...reminderPayments([{ id: 4, label: 'Aangifte', month: 9, day: 20, typicalAmountCents: 5000 }], TODAY, to),
  ];
  return { payments, list: dueList({ payments, today: TODAY, days: o.days, incomes: o.incomes ?? [], balanceNowCents: o.balance === undefined ? 181240 : o.balance, perDayCents: o.perDay ?? 1000 }) };
}
const due = (o: Setup) => setup(o).list;

test('payments in date order, certain or likely, contract end dates respected, a notice date with no amount, no reminder', () => {
  expect(DUE_DAYS).toBe(60);
  expect(due({ commitments: [huur, gym, netflix] }).map((x) => [x.day, x.source, x.label, x.amountCents, x.certain])).toEqual([
    ['2026-09-15', 'contract_notice', 'Sport', null, true], // last day to cancel: 15 Oct less 30 days
    ['2026-09-24', 'fixed_cost', 'Huur', 100000, true],
    ['2026-10-01', 'fixed_cost', 'Sport', 2900, true],
    ['2026-10-06', 'fixed_cost', 'Netflix', 1200, false],
    ['2026-10-24', 'fixed_cost', 'Huur', 100000, true],
    ['2026-11-06', 'fixed_cost', 'Netflix', 1200, false], // Sport's 1 Nov is after its end date
  ]);
});

test('left after each: the balance less every payment so far and the daily allowance until then; short when below 0', () => {
  const r = due({ commitments: [huur, gym, netflix] }).filter((x) => x.source === 'fixed_cost');
  expect(r.map((x) => x.leftAfterCents)).toEqual([70240, 60340, 54140, -63860, -78060]);
  expect(r.map((x) => x.short)).toEqual([false, false, false, true, true]);
});

test('an income on the day of a payment counts in what is left after it; two paydays in the 60 days both count', () => {
  const r = due({ commitments: [huur], incomes: [income({})] });
  expect(r.map((x) => [x.day, x.leftAfterCents, x.short])).toEqual([
    ['2026-09-24', 370240, false], // 181240 + 300000 - 100000 - 11 days of 1000
    ['2026-10-24', 181240 + 600000 - 200000 - 41000, false],
  ]);
});

test('a payday today is in the balance already; a payday on the last day of the range counts', () => {
  const last = { ...monthly(1, 'Last', 1000, 12), certain: true }; // 12 Nov is today + 60
  const r = due({ commitments: [last], incomes: [income({ dayOfMonth: 13 }), income({ id: 2, dayOfMonth: 12, amountCents: 5 })], perDay: 0 });
  // to 12 Oct: the second's 12 Oct. To 12 Nov: the first's 13 Oct (not 13 Sep) and the second's 12 Oct and 12 Nov
  expect(r.map((x) => [x.day, x.leftAfterCents])).toEqual([['2026-10-12', 181240 + 5 - 1000], ['2026-11-12', 181240 + 300000 + 10 - 2000]]);
});

test('no balance known: nothing left after, never NaN; no allowance when Left to spend is 0', () => {
  const none = due({ commitments: [huur], balance: null, incomes: [income({})] });
  expect(none.map((x) => [x.leftAfterCents, x.short])).toEqual([[null, false], [null, false]]);
  expect(due({ commitments: [huur], perDay: 0 })[0].leftAfterCents).toBe(81240);
});

test('a cost with an unknown amount is listed without one and takes nothing off', () => {
  const water = { ...monthly(6, 'Water', 0, 20), certain: true };
  const r = due({ commitments: [water, huur], perDay: 0, days: 20 });
  expect(r.map((x) => [x.label, x.amountCents, x.leftAfterCents, x.short])).toEqual([['Water', null, null, false], ['Huur', 100000, 81240, false]]);
});

test('paid in this period: left out; due today and unpaid: listed, no allowance for the day itself; due today and paid: not', () => {
  const odido = { ...monthly(4, 'Odido', 2700, 15), certain: true };
  expect(due({ commitments: [odido] }).map((x) => x.day)).toEqual(['2026-09-15', '2026-10-15']); // 15 Nov is past the 60 days
  expect(due({ commitments: [odido], paid: [[4, '2026-09-12']] }).map((x) => x.day)).toEqual(['2026-10-15']);
  const today = { ...monthly(5, 'Today', 500, 13), certain: true };
  expect(due({ commitments: [today], incomes: [income({ dayOfMonth: 13 })] })[0]).toMatchObject({ day: TODAY, leftAfterCents: 181240 - 500 });
  expect(due({ commitments: [today], paid: [[5, '2026-09-13']] }).some((x) => x.day === TODAY)).toBe(false);
});

test('two payments on one day: the fixed costs by label, then the instalment, then the notice date', () => {
  const rent = { ...monthly(1, 'B rent', 1000, 5), endDate: '2026-11-04', noticeDays: 30, certain: true }; // notice day 5 Oct
  const gas = { ...monthly(2, 'A gas', 200, 5), certain: true };
  const r = due({ commitments: [rent, gas], liabilities: [klarna], perDay: 0 }).filter((x) => x.day === '2026-10-05');
  expect(r.map((x) => [x.label, x.source, x.leftAfterCents])).toEqual([
    ['A gas', 'fixed_cost', 181040], ['B rent', 'fixed_cost', 180040], ['Klarna', 'outstanding', 169740], ['B rent', 'contract_notice', null],
  ]);
});

test('instalments are listed with their certainty and count in what is left after', () => {
  const r = due({ liabilities: [klarna] });
  expect(r.map((x) => [x.day, x.source, x.certain, x.amountCents])).toEqual([['2026-10-05', 'outstanding', true, 10300], ['2026-11-05', 'outstanding', true, 10300]]);
  expect(r[0].leftAfterCents).toBe(181240 - 10300 - 22000);
});

test('a contract that ends inside the 60 days stops there, and a notice day of today is listed (no notice days: 30)', () => {
  const c = { ...monthly(1, 'Gym', 2900, 1), endDate: '2026-10-13', noticeDays: null, certain: true };
  expect(due({ commitments: [c] }).map((x) => [x.day, x.source])).toEqual([[TODAY, 'contract_notice'], ['2026-10-01', 'fixed_cost']]);
});

test('a yearly cost appears on its due date even though its reserve is already set aside', () => {
  const y: CommitmentRow = { id: 8, label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 10, categoryKey: 'wonen', certain: false };
  expect(due({ commitments: [y] }).map((x) => [x.day, x.certain])).toEqual([['2026-10-12', false]]);
});

test('Due and the Agenda show the same payments on the same days, up to 60 days, the reminders aside', () => {
  const { payments, list } = setup({ commitments: [huur, gym, netflix], liabilities: [klarna] });
  const agenda = buildAgenda({ today: TODAY, tasks: [], payments, filter: 'payments' }).days
    .flatMap((d) => d.items).filter((x) => x.day! <= addDays(TODAY, DUE_DAYS) && x.target!.type !== 'calendar');
  expect(list.map((x) => [x.key, x.day, x.amountCents]).sort()).toEqual(agenda.map((x) => [x.key, x.day, x.amountCents]).sort());
  expect(list).toHaveLength(8);
});

describe('incomeBetween', () => {
  const sum = (i: Partial<IncomeRow>, from: string, to: string) => incomeBetween([income({ amountCents: 100, ...i })], from, to);

  test('monthly: every payday in the range, both ends included, a short month on its last day', () => {
    expect(sum({}, '2026-09-24', '2026-11-24')).toBe(300);
    expect(sum({}, '2026-09-25', '2026-10-23')).toBe(0);
    expect(sum({ dayOfMonth: 31 }, '2027-02-01', '2027-02-28')).toBe(100);
  });
  test('four-weekly: from any known payment date', () => {
    expect(sum({ cadence: 'fourweekly', anchorDate: '2026-09-04', dayOfMonth: null }, '2026-09-14', '2026-11-12')).toBe(200); // 2 and 30 Oct
    expect(sum({ cadence: 'fourweekly', anchorDate: null }, '2026-09-14', '2026-11-12')).toBe(0);
  });
  test('yearly: in its month only; no month, nothing', () => {
    expect(sum({ cadence: 'yearly', month: 10, dayOfMonth: 25 }, '2026-09-14', '2026-11-12')).toBe(100);
    expect(sum({ cadence: 'yearly', month: 5 }, '2026-09-14', '2026-11-12')).toBe(0);
    expect(sum({ cadence: 'yearly', month: null }, '2026-09-14', '2027-11-12')).toBe(0);
  });
  test('no day of the month: the 1st, as the cycle takes it', () => {
    expect(sum({ dayOfMonth: null }, '2026-10-01', '2026-10-01')).toBe(100);
    expect(sum({ dayOfMonth: null }, '2026-10-02', '2026-10-31')).toBe(0);
  });
  test('once-off and quarterly incomes are not expected; an empty range brings nothing', () => {
    expect(sum({ cadence: 'once' }, '2026-09-14', '2026-11-12')).toBe(0);
    expect(sum({ cadence: 'quarterly' }, '2026-09-14', '2026-11-12')).toBe(0);
    expect(sum({ dayOfMonth: 30 }, '2026-10-01', '2026-09-30')).toBe(0);
    expect(sum({ cadence: 'fourweekly', anchorDate: '2026-09-30' }, '2026-10-01', '2026-09-30')).toBe(0);
  });
  test('several incomes add up', () => {
    expect(incomeBetween([income({ amountCents: 100 }), income({ id: 2, amountCents: 7 })], '2026-09-24', '2026-09-24')).toBe(107);
  });
});

test('a bill that has passed and is not booked comes off every left after from the start, with or without a row on its day', () => {
  const payments = setup({ commitments: [huur] }).payments;
  const left = (openCents?: number) => dueList({ payments, today: TODAY, incomes: [], balanceNowCents: 500000, perDayCents: 0, openCents }).map((x) => x.leftAfterCents);
  expect(left()).toEqual([400000, 300000]);
  expect(left(20000)).toEqual([380000, 280000]);
});

test('incomeBetween over New Year', () => {
  expect(incomeBetween([income({ amountCents: 100 })], '2026-12-01', '2027-01-31')).toBe(200);
  expect(incomeBetween([income({ cadence: 'yearly', month: 1, amountCents: 100 })], '2026-12-01', '2027-01-31')).toBe(100);
});

// T7-h: this period's amount per day up to its end, after it that of the period a day lies in (C-17).
describe('the daily allowance past the period', () => {
  const pay = (day: string, amountCents: number, label = 'x') => ({ key: `${label}:${day}`, source: 'fixed_cost' as const, label, amountCents, day, target: { type: 'commitment' as const, id: 1 } });

  test('the ordinary amount: what was left to spend and what is spent, over the period\'s days; never below 0', () => {
    expect(ordinaryPerDayCents({ safeCents: 30930, variableSpentCents: 64270 }, 31)).toBe(3071); // the demo's
    expect(ordinaryPerDayCents({ safeCents: -70000, variableSpentCents: 300000 }, 30)).toBe(7667);
    expect(ordinaryPerDayCents({ safeCents: -70000, variableSpentCents: 60000 }, 30)).toBe(0);
  });

  test('up to the day before a payment: this period\'s amount for at most the days it has left, today included', () => {
    const list = dueList({ payments: [pay('2026-10-23', 0, 'a'), pay('2026-10-24', 0, 'b'), pay('2026-10-25', 0, 'c')], today: '2026-10-22', incomes: [], balanceNowCents: 100000, perDayCents: 12750, periodEnd: '2026-10-23', later: [{ until: '2026-11-23', perDayCents: 3000 }] });
    expect(list.map((x) => x.leftAfterCents)).toEqual([100000 - 12750, 100000 - 25500, 100000 - 25500 - 3000]);
  });

  test('the demo\'s nine rows: 11 days of 28,12, then 29,00, and 250 for savings on payday', () => {
    const payments = ([['Odido', '2026-09-15', 2700], ['Rent', '2026-09-24', 115000], ['Health insurance', '2026-09-28', 14200], ['Klarna', '2026-09-28', 20600],
      ['Energy', '2026-10-01', 14500], ['Gym', '2026-10-01', 2900], ['Car insurance', '2026-10-03', 6800], ['Klarna', '2026-10-05', 10300], ['Netflix', '2026-10-06', 1200]] as const)
      .map(([label, day, cents]) => pay(day, cents, label));
    const list = dueList({ payments, today: TODAY, incomes: [income({ amountCents: 330000 })], balanceNowCents: 205255, perDayCents: 2812, periodEnd: '2026-09-23', later: [{ until: '2026-10-23', perDayCents: 2900 }], savings: [{ day: '2026-09-24', cents: 25000 }] });
    expect(list.map((x) => [x.label, x.leftAfterCents])).toEqual([['Odido', 196931], ['Rent', 361623], ['Health insurance', 335823], ['Klarna', 315223], ['Energy', 292023], ['Gym', 289123], ['Car insurance', 276523], ['Klarna', 260423], ['Netflix', 256323]]);
  });
});

// Clarity C7: "Can I afford it?" reads what is left on any day from the same formula.
describe('leftAfterOn', () => {
  const pay = (day: string, amountCents: number | null, label = 'x') => ({ key: `${label}:${day}`, source: 'fixed_cost' as const, label, amountCents, day, target: { type: 'commitment' as const, id: 1 } });
  const demo = {
    today: TODAY, incomes: [income({ amountCents: 330000 })], balanceNowCents: 205255, perDayCents: 2812, periodEnd: '2026-09-23', later: [{ until: '2026-10-23', perDayCents: 3071 }],
    payments: [pay('2026-09-15', 2700, 'Odido'), pay('2026-09-24', 115000, 'Rent'), pay('2026-09-28', 14200, 'Health insurance'), pay('2026-09-28', 20600, 'Klarna'), pay('2026-10-01', 14500, 'Energy'), pay('2026-10-08', null, 'Notice')],
  };

  test('on the day of a payment it is that row of Due; with two on one day, the last of them', () => {
    const m = moneyAhead(demo);
    const rows = new Map(dueList(demo).filter((x) => x.leftAfterCents != null).map((x) => [x.day, x.leftAfterCents]));
    expect([...rows]).toEqual([['2026-09-15', 196931], ['2026-09-24', 386623], ['2026-09-28', 339539], ['2026-10-01', 315826]]);
    for (const [day, left] of rows) expect([day, leftAfterOn(m, day)]).toEqual([day, left]);
  });
  test('on any other day: today, the last day of the period, payday, and past the last amount per day', () => {
    const m = moneyAhead(demo);
    expect(leftAfterOn(m, TODAY)).toBe(205255);
    expect(leftAfterOn(m, '2026-09-23')).toBe(205255 - 2700 - 10 * 2812); // the day itself is still to be spent
    expect(leftAfterOn(m, '2026-09-24')).toBe(205255 - 2700 - 11 * 2812 + 330000 - 115000);
    expect(leftAfterOn(m, '2026-10-24')).toBe(205255 - 2700 - 11 * 2812 + 660000 - 115000 - 34800 - 14500 - 30 * 3071);
    expect(leftAfterOn(m, '2026-09-01')).toBe(205255); // a day before today is today
  });
  test('a salary that came early, bills not booked yet, no balance', () => {
    const early = { ...demo, today: '2026-09-22', periodEnd: '2026-10-23', received: [{ incomeId: 1, until: '2026-09-25' }], openCents: 5000 };
    expect(leftAfterOn(moneyAhead(early), '2026-09-24')).toBe(205255 - 5000 - 115000 - 2 * 2812);
    expect(leftAfterOn(moneyAhead(early), '2026-10-24')).toBe(205255 - 5000 + 330000 - 115000 - 34800 - 14500 - 32 * 2812);
    expect(leftAfterOn(moneyAhead({ ...demo, balanceNowCents: null }), '2026-09-24')).toBeNull();
  });
  test('without the end of a period the amount per day goes on', () => {
    expect(leftAfterOn(moneyAhead({ payments: [], today: TODAY, incomes: [], balanceNowCents: 100000, perDayCents: 1000 }), '2026-10-13')).toBe(70000);
  });
});
