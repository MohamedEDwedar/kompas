import { commitmentPayments } from '../agendaPayments';
import { commitmentRisks, cycleQuantities, payingDebit, type CommitmentRow, type CycleInputs } from '../budget';
import { cycleFor } from '../cycle';
import { instalmentsDue, type LiabilityFacts } from '../outstanding';
import { occurrencesBetween } from '../occurrence';
import { applyShares, syntheticIds } from '@/sharing/yourShare';

// C7 M-e: a salary that comes early makes a period longer than a month, and a monthly bill can fall due in it twice. Left to spend took it off once, so it offered a
// rent too much. The salary of 1 November came on Friday 30 October: the period runs to 30 November, with the rent of the 31st on 31 October and on 30 November.
const NOV = cycleFor(1, new Date('2026-11-10T12:00:00Z'), ['2026-10-30']);
const rent = (o: object = {}) => ({ id: 1, label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 31, dueMonth: null, categoryKey: 'wonen', ...o }) as CommitmentRow;
const of = (c: CommitmentRow, o: Partial<CycleInputs> = {}, cycle = NOV) => cycleQuantities({
  cycle, incomes: [{ id: 1, amountCents: 300000, cadence: 'monthly', dayOfMonth: 1, month: null, isPrimary: true }], commitments: [c], paidCommitmentIds: [], debitDays: new Map(), receivedIncomeCents: 0,
  provisionsMonthlyCents: 0, savingsTargetCents: 0, variableSpentCents: 0, cashCents: 0, pendingWishesCents: 0, instalments: [], liabilitiesCents: 0, balanceNowCents: null, ...o,
});
const open = (c: CommitmentRow, o: Partial<CycleInputs> = {}) => { const q = of(c, o); return [q.fixedPaidCents, q.remaining.map((r) => r.dueDate)]; };
const debits = (...days: string[]) => ({ debitDays: new Map([[1, days]]), paidCommitmentIds: days.some((d) => d >= NOV.start && d <= NOV.end) ? [1] : [] });

test('both bills come off Left to spend, and both are to be paid', () => {
  expect([NOV.start, NOV.end]).toEqual(['2026-10-30', '2026-11-30']);
  const q = of(rent());
  expect([q.fixedDueCents, q.fixedForLeftCents, q.fixedRemainingCents, q.safeCents]).toEqual([200000, 200000, 200000, 100000]);
  expect(q.fixedForLeft).toEqual([{ id: 1, label: 'Huur', amountCents: 100000 }, { id: 1, label: 'Huur', amountCents: 100000 }]);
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
  expect(of(rent({ dueDay: 23 }), {}, sep).fixedForLeftCents).toBe(200000);
  expect(of(rent({ dueDay: 24 }), {}, sep).fixedForLeftCents).toBe(100000);
});

test('over any row of periods every due day counts once', () => {
  const salaries = ['2026-10-30', '2027-01-29', '2027-04-30', '2027-07-30']; // of 1 November, February, May and August
  for (const dueDay of [1, 15, 28, 29, 30, 31]) {
    let counted = 0;
    let day = '2026-10-01';
    while (day < '2027-09-01') {
      const cycle = cycleFor(1, new Date(`${day}T12:00:00Z`), salaries);
      counted += of(rent({ dueDay }), {}, cycle).fixedForLeftCents / 100000;
      day = cycle.nextPayday;
    }
    expect([dueDay, counted]).toEqual([dueDay, occurrencesBetween(rent({ dueDay }), '2026-10-01', '2027-08-31').length]);
  }
});

test('a loan that is paid on the 31st has two instalments', () => {
  const loan: LiabilityFacts = { id: 9, label: 'Lening', balanceKnown: true, balanceCents: 500000, instalmentCents: 10000, dueDay: 31, schedule: [] };
  expect(instalmentsDue([loan], NOV).map((x) => [x.date, x.amountCents])).toEqual([['2026-10-31', 10000], ['2026-11-30', 10000]]);
  expect(instalmentsDue([{ ...loan, balanceCents: 10000 }], NOV).map((x) => x.date)).toEqual(['2026-10-31']); // paid off by then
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
  const days = (paidIds: number[]) => commitmentPayments({ commitments: [theirs], paidIds: paidIds as unknown as ReadonlySet<number>, cycle: NOV, today: '2026-10-30', to: '2026-12-15' }).map((p) => p.day);
  expect([days([]), days([id]), days([id, id])]).toEqual([['2026-10-31', '2026-11-30'], ['2026-11-30'], []]);
});
