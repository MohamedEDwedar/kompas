import { commitmentPayments, lateInstalmentCents, liabilityPayments, reminderPayments } from '../agendaPayments';
import { occurrencesBetween } from '../occurrence';
import type { CommitmentRow } from '../budget';
import type { LiabilityFacts } from '../outstanding';

const C = (o: Partial<CommitmentRow>): CommitmentRow => ({ id: 1, label: 'Rent', amountCents: 115000, cadence: 'monthly', dueDay: 23, dueMonth: null, categoryKey: 'wonen', ...o });
const L = (o: Partial<LiabilityFacts>): LiabilityFacts => ({ id: 5, label: 'Klarna', balanceKnown: true, balanceCents: 9000, instalmentCents: 4000, dueDay: 6, schedule: [], ...o });
const cycle = { start: '2026-09-25', end: '2026-10-24' };

test('occurrencesBetween lists every due day in a range, across the year end', () => {
  expect(occurrencesBetween(C({ dueDay: 15 }), '2026-11-20', '2027-02-20')).toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);
  expect(occurrencesBetween(C({ cadence: 'yearly', dueMonth: 3, dueDay: 1 }), '2026-10-05', '2027-04-01')).toEqual(['2027-03-01']);
});

describe('commitmentPayments', () => {
  const base = { paidIds: new Set<number>(), cycle, today: '2026-10-05', to: '2026-11-30' };
  test('lists monthly occurrences with their amount', () => {
    const p = commitmentPayments({ ...base, commitments: [C({})] });
    expect(p.map((x) => [x.day, x.amountCents, x.source])).toEqual([['2026-10-23', 115000, 'fixed_cost'], ['2026-11-23', 115000, 'fixed_cost']]);
    expect(p[0]).toMatchObject({ key: 'pay:fixed_cost:1:2026-10-23', target: { type: 'commitment', id: 1 } });
  });
  test('an occurrence already paid is left out; the next one still shows', () => {
    const p = commitmentPayments({ ...base, commitments: [C({})], paidIds: new Set([1]), debitDays: new Map([[1, ['2026-10-23']]]) });
    expect(p.map((x) => x.day)).toEqual(['2026-11-23']);
  });
  test('a shared line (synthetic negative id) keeps its id for the router', () => {
    const p = commitmentPayments({ ...base, commitments: [C({ id: -123456 })] });
    expect(p[0].target).toEqual({ type: 'commitment', id: -123456 });
  });
  test('nothing is predicted after the contract end date, and a notice date already behind us is left out', () => {
    const p = commitmentPayments({ ...base, commitments: [C({ endDate: '2026-11-01', noticeDays: 30 })] });
    expect(p.filter((x) => x.source === 'fixed_cost').map((x) => x.day)).toEqual(['2026-10-23']);
    expect(p.filter((x) => x.source === 'contract_notice')).toEqual([]);
  });
  test('a notice date still ahead shows as a payment-free item; no notice days counts 30', () => {
    expect(commitmentPayments({ ...base, commitments: [C({ endDate: '2026-12-31', noticeDays: 60 })] }).find((x) => x.source === 'contract_notice'))
      .toMatchObject({ day: '2026-11-01', amountCents: null, label: 'Rent', target: { type: 'commitment', id: 1 } });
    expect(commitmentPayments({ ...base, commitments: [C({ endDate: '2026-11-20', noticeDays: null })] }).find((x) => x.source === 'contract_notice')?.day).toBe('2026-10-21');
  });
  test('a cost that has not started is not predicted; an unknown amount shows none', () => {
    const p = commitmentPayments({ ...base, commitments: [C({ startDate: '2026-11-01' }), C({ id: 2, label: 'Water', amountCents: 0 })] });
    expect(p.map((x) => [x.label, x.day, x.amountCents])).toEqual([['Rent', '2026-11-23', 115000], ['Water', '2026-10-23', null], ['Water', '2026-11-23', null]]);
  });
  test('likely only when the cost says so; a notice date is certain', () => {
    const p = commitmentPayments({ ...base, commitments: [C({ certain: false, endDate: '2026-12-15' }), C({ id: 2 })] });
    expect(p.map((x) => [x.target.id, x.source, x.certain])).toEqual([
      [1, 'fixed_cost', false], [1, 'fixed_cost', false], [1, 'contract_notice', true], [2, 'fixed_cost', true], [2, 'fixed_cost', true],
    ]);
  });
});

describe('liabilityPayments (wraps instalmentsDue)', () => {
  test('purchase tables give the dates and sum a shared day; past dates are left out', () => {
    const l = L({ balanceCents: 9500, instalmentCents: 4750, schedule: [{ merchant: 'A', due: '2026-10-06', amountCents: 2000 }, { merchant: 'B', due: '2026-10-06', amountCents: 2750 }, { merchant: 'C', due: '2026-09-06', amountCents: 9999 }] });
    expect(liabilityPayments([l], '2026-10-05', '2026-12-31')).toEqual([expect.objectContaining({ day: '2026-10-06', amountCents: 4750, label: 'Klarna', source: 'outstanding', target: { type: 'liability', id: 5 } })]);
  });
  test('a table 70 days out is found in a later window', () => {
    const l = L({ schedule: [{ merchant: '', due: '2026-12-10', amountCents: 3000 }] });
    expect(liabilityPayments([l], '2026-10-05', '2027-01-03').map((x) => [x.day, x.amountCents])).toEqual([['2026-12-10', 3000]]);
  });
  test('without a table: the due day and instalment until a known balance is used up', () => {
    expect(liabilityPayments([L({})], '2026-10-05', '2026-12-31').map((x) => [x.day, x.amountCents])).toEqual([['2026-10-06', 4000], ['2026-11-06', 4000], ['2026-12-06', 1000]]);
  });
  test('an instalment due today is listed', () => {
    expect(liabilityPayments([L({ dueDay: 5 })], '2026-10-05', '2026-10-05').map((x) => [x.day, x.amountCents])).toEqual([['2026-10-05', 4000]]);
  });
  test('certain with a purchase table, likely for the learned instalment', () => {
    const table = L({ id: 6, schedule: [{ merchant: '', due: '2026-10-06', amountCents: 100 }] });
    expect(liabilityPayments([table, L({})], '2026-10-05', '2026-10-31').map((x) => [x.target.id, x.certain])).toEqual([[6, true], [5, false]]);
  });
  test('an unknown balance keeps the learned instalment going', () => {
    expect(liabilityPayments([L({ balanceKnown: false, balanceCents: 0 })], '2026-10-05', '2026-12-31').map((x) => x.amountCents)).toEqual([4000, 4000, 4000]);
  });
  test('nothing owed, no instalment or no due day: nothing', () => {
    expect(liabilityPayments([L({ balanceCents: 0 }), L({ id: 2, dueDay: null }), L({ id: 3, instalmentCents: null })], '2026-10-05', '2026-12-31')).toEqual([]);
  });
});

describe('reminderPayments', () => {
  test('calendar events by month, this year and the next; same day sorts by label', () => {
    const events = [{ id: 7, label: 'Vakantiegeld', month: 11, day: null, typicalAmountCents: null }, { id: 9, label: 'Belasting', month: 11, day: 1, typicalAmountCents: 500 }, { id: 8, label: 'Aangifte', month: 12, day: 31, typicalAmountCents: null }];
    expect(reminderPayments(events, '2026-10-05', '2027-01-03').map((x) => [x.key, x.label, x.day, x.amountCents, x.source, x.target.type])).toEqual([
      ['pay:yearly_cost:e9:2026-11-01', 'Belasting', '2026-11-01', 500, 'yearly_cost', 'calendar'],
      ['pay:yearly_cost:e7:2026-11-01', 'Vakantiegeld', '2026-11-01', null, 'yearly_cost', 'calendar'],
      ['pay:yearly_cost:e8:2026-12-31', 'Aangifte', '2026-12-31', null, 'yearly_cost', 'calendar'],
    ]);
  });
});

// T6-d: paid is a linked debit within 7 days of the due day, as in the alerts, not any debit in the period.
describe('paid by a debit near its day', () => {
  const rows = (debits: string[], o: Partial<CommitmentRow> = {}, paidIds: number[] = [o.id ?? 1]) =>
    commitmentPayments({ commitments: [C(o)], paidIds: new Set(paidIds), debitDays: new Map(debits.length ? [[o.id ?? 1, debits]] : []), cycle, today: '2026-10-05', to: '2026-11-30' }).map((x) => x.day);

  test('within 7 days either way, not 8', () => {
    expect(rows(['2026-10-16'])).toEqual(['2026-11-23']);
    expect(rows(['2026-10-30'])).toEqual(['2026-11-23']);
    expect(rows(['2026-10-15'])).toEqual(['2026-10-23', '2026-11-23']);
    expect(rows([])).toEqual(['2026-10-23', '2026-11-23']);
  });
  test('a partner\'s line has no debit: paid in this period is paid', () => {
    expect(rows([], { id: -7 }, [-7])).toEqual(['2026-11-23']);
  });
});

// T6-c: a part paid early is off its order's remainder, so it is not listed or taken off again.
describe('a purchase table against what is still open of its order', () => {
  // One order with these parts, of which `remainingCents` is still open.
  const parts = (remainingCents: number, ...schedule: [string, number][]) => {
    const rows = schedule.map(([due, amountCents]) => ({ merchant: '', due, amountCents }));
    return liabilityPayments([L({ balanceCents: remainingCents, schedule: rows, orders: [{ amountCents: rows.reduce((a, r) => a + r.amountCents, 0), remainingCents, parts: rows }] })], '2026-10-09', '2026-12-31').map((x) => [x.day, x.amountCents]);
  };

  test('paid early in full: nothing, and no learned instalment in its place', () => {
    expect(parts(0, ['2026-10-20', 10000])).toEqual([]);
  });
  test('the first of three paid early: it goes, and a part paid half is half', () => {
    expect(parts(20000, ['2026-10-20', 10000], ['2026-11-20', 10000], ['2026-12-20', 10000])).toEqual([['2026-11-20', 10000], ['2026-12-20', 10000]]);
    expect(parts(25000, ['2026-12-20', 10000], ['2026-10-20', 10000], ['2026-11-20', 10000])).toEqual([['2026-10-20', 5000], ['2026-11-20', 10000], ['2026-12-20', 10000]]);
  });
  test('paid today: not listed', () => {
    expect(parts(10000, ['2026-10-09', 10000], ['2026-11-09', 10000])).toEqual([['2026-11-09', 10000]]);
  });
  test('a late part still open: nothing comes off', () => {
    expect(parts(20000, ['2026-10-01', 10000], ['2026-10-20', 10000])).toEqual([['2026-10-20', 10000]]);
  });
});

// T7-d: what is paid is found per order, never from the provider's balance.
describe('paid parts are found per order', () => {
  const part = (due: string, amountCents: number, merchant = '') => ({ merchant, due, amountCents });
  const rows = (o: Partial<LiabilityFacts>) => liabilityPayments([L(o)], '2026-10-09', '2026-12-31').map((x) => [x.day, x.amountCents, x.certain]);

  test('a balance of 0, typed by the owner or eaten by older payments, hides no open order', () => {
    const p = [part('2026-11-07', 10000)];
    expect(rows({ balanceCents: 0, schedule: p, orders: [{ amountCents: 10000, remainingCents: 10000, parts: p }] })).toEqual([['2026-11-07', 10000, true]]);
  });
  test('two orders at one provider, one paid: only the open one', () => {
    const paid = [part('2026-10-20', 5000, 'A')], open = [part('2026-10-20', 7000, 'B'), part('2026-11-20', 7000, 'B')];
    expect(rows({ balanceCents: 0, schedule: [...paid, ...open], orders: [{ amountCents: 5000, remainingCents: 0, parts: paid }, { amountCents: 14000, remainingCents: 14000, parts: open }] }))
      .toEqual([['2026-10-20', 7000, true], ['2026-11-20', 7000, true]]);
  });
  // An order without a table (no first date) has no parts: the learned instalment stands for it, as before, also when the balance is unknown.
  test('an order without a table and an unknown balance: the learned instalment on its due day, likely', () => {
    expect(rows({ balanceKnown: false, balanceCents: 0, orders: [{ amountCents: 30000, remainingCents: 30000, parts: [] }] }))
      .toEqual([['2026-11-06', 4000, false], ['2026-12-06', 4000, false]]);
  });
});

// T7-k: what is paid of an order is its amount less its remainder, whatever its table adds up to.
describe('a table that does not add up to its order', () => {
  // Financing with costs: € 300, the mail's table 12 × € 27 = € 324.
  const table = Array.from({ length: 12 }, (_, i) => ({ merchant: '', due: `2027-${String(i + 1).padStart(2, '0')}-05`, amountCents: 2700 }));
  const rows = (amountCents: number, remainingCents: number) =>
    liabilityPayments([L({ balanceCents: remainingCents, schedule: table, orders: [{ amountCents, remainingCents, parts: table }] })], '2027-01-01', '2027-03-31').map((x) => x.amountCents);

  test('nothing paid: every part in full, also after the owner lowered the amount', () => {
    expect(rows(30000, 30000)).toEqual([2700, 2700, 2700]);
    expect(rows(24000, 24000)).toEqual([2700, 2700, 2700]);
  });
  test('one part paid: the first is gone', () => {
    expect(rows(30000, 27300)).toEqual([2700, 2700]);
  });
  test('paid off: no part, though the table adds up to more', () => {
    expect(rows(30000, 0)).toEqual([]);
  });
});

// C6 M-4: a credit card or a loan has no order and no table, only an amount and a day that Kompas learned from its debits. Its days are paid as those of a fixed cost are: by
// a debit near them. Before, a debit of the day before left the instalment in the list, so it came off twice; one that is late was in nothing at all.
describe('an instalment without an order: which of its days is paid', () => {
  const days = (o: Partial<LiabilityFacts>, today = '2026-10-05') => liabilityPayments([L({ balanceCents: 90000, ...o })], today, '2026-11-30').map((x) => x.day);
  test.each<[name: string, lastPaid: string | null, today: string, days: string[]]>([
    ['debited the day before', '2026-10-05', '2026-10-05', ['2026-11-06']],
    ['debited on the day itself', '2026-10-06', '2026-10-06', ['2026-11-06']],
    ['seven days early', '2026-09-29', '2026-10-05', ['2026-11-06']],
    ['eight days early: that was something else', '2026-09-28', '2026-10-05', ['2026-10-06', '2026-11-06']],
    ['the one of last month', '2026-09-06', '2026-10-05', ['2026-10-06', '2026-11-06']],
    ['no debit known', null, '2026-10-05', ['2026-10-06', '2026-11-06']],
  ])('%s', (_name, lastPaid, today, expected) => expect(days({ lastPaid }, today)).toEqual(expected));

  test('with a known balance the last one is what is left, after the debit too', () => {
    const rows = (balanceCents: number, lastPaid: string) => liabilityPayments([L({ balanceCents, lastPaid })], '2026-10-05', '2026-12-31').map((x) => [x.day, x.amountCents]);
    expect(rows(9000, '2026-09-06')).toEqual([['2026-10-06', 4000], ['2026-11-06', 4000], ['2026-12-06', 1000]]);
    expect(rows(5000, '2026-10-05')).toEqual([['2026-11-06', 4000], ['2026-12-06', 1000]]); // the debit has lowered it
  });

  test.each<[name: string, o: Partial<LiabilityFacts>, today: string, cents: number]>([
    ['three days past, no debit: it is still in the balance', { lastPaid: '2026-09-06' }, '2026-10-09', 4000],
    ['on its day it is in the list', { lastPaid: '2026-09-06' }, '2026-10-06', 0],
    ['seven days past', { lastPaid: '2026-09-06' }, '2026-10-13', 4000],
    ['eight days past: nobody knows any more', { lastPaid: '2026-09-06' }, '2026-10-14', 0],
    ['debited two days late', { lastPaid: '2026-10-08' }, '2026-10-09', 0],
    ['debited early', { lastPaid: '2026-10-04' }, '2026-10-09', 0],
    ['less is owed than that', { lastPaid: '2026-09-06', balanceCents: 1500 }, '2026-10-09', 1500],
    ['nothing is owed any more', { lastPaid: '2026-09-06', balanceCents: 0 }, '2026-10-09', 0],
    ['nobody knows what is owed', { lastPaid: '2026-09-06', balanceKnown: false, balanceCents: 0 }, '2026-10-09', 4000],
    ['typed by hand, never debited: the bank may never show it', { lastPaid: null }, '2026-10-09', 0],
  ])('late: %s', (_name, o, today, cents) => expect(lateInstalmentCents([L({ balanceCents: 90000, ...o })], today)).toBe(cents));
});
