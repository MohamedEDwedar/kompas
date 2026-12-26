import { commitmentPayments, liabilityPayments } from '../agendaPayments';
import { commitmentRisks, cycleQuantities, payingDebit, type CommitmentRow, type CycleInputs } from '../budget';
import { cycleFor } from '../cycle';
import { instalmentsDue, type LiabilityFacts } from '../outstanding';
import { occurrencesBetween } from '../occurrence';
import { addDays } from '@/lib/dateMath';
import { applyShares, syntheticIds } from '@/sharing/yourShare';

// C7 M-e: a salary that comes early makes a period longer than a month, and a monthly bill can fall due in it twice. Both are to be paid, but Left to spend takes it off
// once (K-9): the first one was in the period before until the salary came, and its money is still on the account.
// The salary of 1 November came on Friday 30 October: the period runs to 30 November, with the rent of the 31st on 31 October and on 30 November.
const NOV = cycleFor(1, new Date('2026-11-10T12:00:00Z'), ['2026-10-30']);
const rent = (o: object = {}) => ({ id: 1, label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 31, dueMonth: null, categoryKey: 'wonen', ...o }) as CommitmentRow;
const base: CycleInputs = {
  cycle: NOV, incomes: [{ id: 1, amountCents: 300000, cadence: 'monthly', dayOfMonth: 1, month: null, isPrimary: true }], commitments: [], paidCommitmentIds: [], debitDays: new Map(), receivedIncomeCents: 0,
  provisionsMonthlyCents: 0, savingsTargetCents: 0, variableSpentCents: 0, cashCents: 0, pendingWishesCents: 0, instalments: [], liabilitiesCents: 0, balanceNowCents: null,
};
const of = (c: CommitmentRow, o: Partial<CycleInputs> = {}, cycle = NOV) => cycleQuantities({ ...base, cycle, commitments: [c], ...o });
const open = (c: CommitmentRow, o: Partial<CycleInputs> = {}) => { const q = of(c, o); return [q.fixedPaidCents, q.remaining.map((r) => r.dueDate)]; };
const debits = (...days: string[]) => ({ debitDays: new Map([[1, days]]), paidCommitmentIds: days.some((d) => d >= NOV.start && d <= NOV.end) ? [1] : [] });

test('both bills are to be paid, and one comes off Left to spend', () => {
  expect([NOV.start, NOV.end]).toEqual(['2026-10-30', '2026-11-30']);
  const q = of(rent());
  expect([q.fixedDueCents, q.fixedForLeftCents, q.fixedRemainingCents, q.safeCents]).toEqual([200000, 100000, 200000, 200000]);
  expect(q.fixedForLeft).toEqual([{ id: 1, label: 'Huur', amountCents: 100000 }]);
  expect(q.remaining.map((r) => r.dueDate)).toEqual(['2026-10-31', '2026-11-30']);
  expect(commitmentRisks({ ...q, perDayCents: 0 }, 150000)).toEqual([{ id: 1, shortCents: 50000 }]); // the second one
});

test('each is paid by its own debit', () => {
  expect(open(rent(), debits('2026-10-31'))).toEqual([100000, ['2026-11-30']]);
  expect(open(rent(), debits('2026-11-28'))).toEqual([100000, ['2026-10-31']]);
  expect(open(rent(), debits('2026-11-02', '2026-12-01'))).toEqual([200000, []]);
  expect(open(rent(), debits('2026-11-14'))).toEqual([100000, ['2026-11-30']]); // near neither: the first that is open
  expect(open(rent(), { debitDays: undefined, paidCommitmentIds: [1] })).toEqual([100000, ['2026-11-30']]);
  expect([payingDebit(rent(), NOV, ['2026-10-31']), payingDebit(rent(), NOV, ['2026-10-31', '2026-11-30'])]).toEqual([null, '2026-11-30']);
});

test('a contract that ends in between, and the bills of the days before payday', () => {
  expect(of(rent({ endDate: '2026-11-15' })).fixedForLeftCents).toBe(100000);
  const sep = cycleFor(24, new Date('2026-09-22T12:00:00Z'), ['2026-09-22']); // 22 September to 23 October
  const early = of(rent({ dueDay: 23 }), {}, sep);
  expect([early.fixedDueCents, early.fixedForLeftCents]).toEqual([200000, 100000]);
  expect(of(rent({ dueDay: 24 }), {}, sep).fixedForLeftCents).toBe(100000);
});

// The household of the review (I-1): payday the 24th, the salary of Sunday 24 January comes on Friday the 22nd, and the rent goes off on the 23rd.
test('from day to day: what two periods offer and their bills are what came in', () => {
  const on = (day: string, salaries: string[]) => cycleQuantities({ ...base, cycle: cycleFor(24, new Date(`${day}T12:00:00Z`), salaries), commitments: [rent({ dueDay: 23 })] });
  const before = on('2027-01-21', ['2026-12-24']); // to 23 January: the rent of that day is in it
  const after = on('2027-01-22', ['2026-12-24', '2027-01-22']); // to 23 February
  expect([before.safeCents, after.safeCents]).toEqual([200000, 200000]);
  const bills = 2 * 100000; // 23 January and 23 February
  expect(before.safeCents + after.safeCents + bills).toBe(2 * 300000);
  expect(after.remaining.map((r) => r.dueDate)).toEqual(['2027-01-23', '2027-02-23']);
});

test('over any row of periods, looked at afterwards, every due day is due once', () => {
  const salaries = ['2026-10-30', '2027-01-29', '2027-04-30', '2027-07-30']; // of 1 November, February, May and August
  for (const dueDay of [1, 15, 28, 29, 30, 31]) {
    let counted = 0;
    let day = '2026-10-01';
    while (day < '2027-09-01') {
      const cycle = cycleFor(1, new Date(`${day}T12:00:00Z`), salaries);
      counted += of(rent({ dueDay }), {}, cycle).fixedDueCents / 100000;
      day = cycle.nextPayday;
    }
    expect([dueDay, counted]).toEqual([dueDay, occurrencesBetween(rent({ dueDay }), '2026-10-01', '2027-08-31').length]);
  }
});

test('a loan that is paid on the 31st comes off Left to spend once too', () => {
  const loan: LiabilityFacts = { id: 9, label: 'Lening', balanceKnown: true, balanceCents: 500000, instalmentCents: 10000, dueDay: 31, schedule: [] };
  expect(instalmentsDue([loan], NOV).map((x) => [x.date, x.amountCents])).toEqual([['2026-10-31', 10000]]);
  // Due and the Agenda have both.
  expect(liabilityPayments([loan], '2026-10-30', '2026-11-30').map((p) => p.day)).toEqual(['2026-10-31', '2026-11-30']);
});

test("a partner's line: each settle-up pays one of the two", () => {
  const members = [{ id: 'a', splitIncomeCents: null }, { id: 'b', splitIncomeCents: null }];
  const line = { shareId: 'L1', payerId: 'a', label: 'Huur', amountCents: 200000, since: '2026-09-01', mode: 'equal' as const, cadence: 'monthly' as const, dueDay: 31, dueMonth: null, categoryKey: 'wonen', attachedId: null };
  const id = syntheticIds(['L1']).get('L1')!;
  const paid = (settled: number) => applyShares([], [line], members, 'b', NOV, { a: settled }).paidSyntheticIds;
  expect([paid(99999), paid(100000), paid(200000), paid(500000)]).toEqual([[], [id], [id, id], [id, id]]);
  const theirs = rent({ id });
  expect(open(theirs, { paidCommitmentIds: [id] })).toEqual([100000, ['2026-11-30']]);
  expect(open(theirs, { paidCommitmentIds: [id, id] })).toEqual([200000, []]);
  // Due and the Agenda show the one that is left.
  const days = (paidIds: number[]) => commitmentPayments({ commitments: [theirs], paidIds, cycle: NOV, today: '2026-10-30', to: '2026-12-15' }).map((p) => p.day);
  expect([days([]), days([id]), days([id, id])]).toEqual([['2026-10-31', '2026-11-30'], ['2026-11-30'], []]);
});

// K-13: a payday on the 29th to 31st moves with a short month, and a bill just before it then falls in no period of that month and twice in the next. Nothing was held back
// for the first one, so both are to come off. Of two only the one before the payday itself is of the period before (K-9): there the salary came early.
describe('a bill just before a payday at the end of the month', () => {
  const on = (payday: number, day: string, salaries: string[] = []) => cycleFor(payday, new Date(`${day}T12:00:00Z`), salaries);
  const taken = (dueDay: number, cycle: typeof NOV) => of(rent({ dueDay }), {}, cycle).fixedForLeftCents / 100000;

  test('payday the 30th, a bill of the 29th: none in the period of February, and both in that of March', () => {
    const feb = on(30, '2027-02-10'), mar = on(30, '2027-03-10');
    expect([feb.start, feb.end, mar.start, mar.end]).toEqual(['2027-01-30', '2027-02-27', '2027-02-28', '2027-03-29']);
    expect([taken(29, feb), taken(29, mar)]).toEqual([0, 2]);
    expect(of(rent({ dueDay: 29 }), {}, mar).fixedForLeft).toEqual([{ id: 1, label: 'Huur', amountCents: 100000 }, { id: 1, label: 'Huur', amountCents: 100000 }]);
  });

  test('payday the 31st, a bill of the 30th: the same after every month of 30 days', () => {
    expect([taken(30, on(31, '2027-04-10')), taken(30, on(31, '2027-05-10')), taken(30, on(31, '2027-06-10'))]).toEqual([0, 2, 0]);
  });

  test('over two years every bill comes off once, whatever the payday and its own day', () => {
    const wrong: string[] = [];
    for (const payday of [1, 24, 28, 29, 30, 31]) for (const dueDay of [1, 23, 27, 28, 29, 30, 31]) {
      const first = on(payday, '2026-06-15').start;
      let n = 0, day = first;
      while (day < '2028-06-01') { const c = on(payday, day); n += taken(dueDay, c); day = c.nextPayday; }
      const bills = occurrencesBetween(rent({ dueDay }), first, addDays(day, -1)).length;
      if (n !== bills) wrong.push(`payday ${payday}, bill of the ${dueDay}: ${n} of ${bills}`);
    }
    expect(wrong).toEqual([]);
  });

  test('with a salary that comes early: the bill before the payday itself is of the period before, the one after it is not', () => {
    const early = on(30, '2027-03-10', ['2027-02-26']); // of Sunday 28 February, on the Friday
    expect([early.start, early.end]).toEqual(['2027-02-26', '2027-03-29']);
    expect([taken(26, early), taken(27, early), taken(28, early), taken(29, early)]).toEqual([1, 1, 2, 2]);
  });

  test('a loan too', () => {
    const loan: LiabilityFacts = { id: 9, label: 'Lening', balanceKnown: true, balanceCents: 500000, instalmentCents: 10000, dueDay: 29, schedule: [] };
    expect(instalmentsDue([loan], on(30, '2027-02-10'))).toEqual([]);
    expect(instalmentsDue([loan], on(30, '2027-03-10')).map((x) => x.date)).toEqual(['2027-02-28', '2027-03-29']);
  });

  // M-6: a loan that ends in such a period. What was debited counts in full: it is part of what the period pays.
  test.each<[name: string, o: Partial<LiabilityFacts>, cents: number[]]>([
    ['one instalment is left', { balanceCents: 10000 }, [10000]],
    ['one and a half are left', { balanceCents: 15000 }, [10000, 5000]],
    ['the last one but one was debited', { balanceCents: 10000, lastPaid: '2027-03-01' }, [10000, 10000]],
    ['nobody knows what is owed', { balanceKnown: false, balanceCents: 0 }, [10000, 10000]],
    ['a period that is long over, of a loan that is nearly paid now', { balanceCents: 10000, lastPaid: '2027-06-29' }, [10000, 10000]],
  ])('no more comes off than a loan still has: %s', (_name, o, cents) => {
    const loan: LiabilityFacts = { id: 9, label: 'Lening', balanceKnown: true, balanceCents: 500000, instalmentCents: 10000, dueDay: 29, schedule: [], ...o };
    expect(instalmentsDue([loan], on(30, '2027-03-10')).map((x) => x.amountCents)).toEqual(cents);
  });
});
