import { cycleFor } from '../cycle';
import { commitmentRisks, cycleQuantities, type CommitmentRow, type CycleInputs } from '../budget';

// T7-i: a fixed cost is paid by a linked debit near its due day (paidWindow.ts), as the Agenda, Due and the alerts have it, not by any debit of the period:
// the rent of payday is often debited the day before, in the period before.
const DEC = cycleFor(24, new Date('2027-01-17T12:00:00Z')); // 24 Dec 2026 – 23 Jan 2027
const cost = (o: object = {}) => ({ id: 1, label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 24, dueMonth: null, categoryKey: 'wonen', ...o }) as CommitmentRow;
/** The linked debits of cost 1, and what the period makes of them: still to pay, and paid. */
const of = (c: CommitmentRow, debits: string[], cycle = DEC, o: Partial<CycleInputs> = {}) => {
  const inCycle = debits.some((d) => d >= cycle.start && d <= cycle.end);
  return cycleQuantities({
    cycle, incomes: [], commitments: [c], paidCommitmentIds: inCycle ? [c.id] : [], debitDays: new Map([[c.id, debits]]), receivedIncomeCents: 0, provisionsMonthlyCents: 0, savingsTargetCents: 0, variableSpentCents: 0,
    cashCents: 0, pendingWishesCents: 0, instalments: [], liabilitiesCents: 0, balanceNowCents: null, ...o,
  } as CycleInputs);
};
const split = (...a: Parameters<typeof of>) => { const q = of(...a); return [q.fixedRemainingCents, q.fixedPaidCents]; };

test('the rent of payday, debited up to 7 days before it, is paid; nothing of it is at risk', () => {
  for (const day of ['2026-12-23', '2026-12-17', '2026-12-24', '2026-12-31']) expect([day, split(cost(), [day])]).toEqual([day, [0, 100000]]);
  expect(split(cost(), ['2026-12-16'])).toEqual([100000, 0]); // 8 days: of no bill of this period
  const q = of(cost(), ['2026-12-23']);
  expect(commitmentRisks(q, 0)).toEqual([]);
  expect(q.fixedForLeftCents).toBe(100000); // Left to spend counts a bill in its own period, paid or not
});

test('a debit counts for the bill it lies near, not for another one of the same cost', () => {
  // On 23 January the next rent goes: it does not pay that of 24 December.
  expect(split(cost(), ['2027-01-23'])).toEqual([100000, 0]);
  expect(split(cost(), ['2026-12-23', '2027-01-23'])).toEqual([0, 100000]);
  // Due on the 23rd: the bill of 23 December came four days late, that of 23 January is still to come.
  expect(split(cost({ dueDay: 23 }), ['2026-12-27'])).toEqual([100000, 0]);
});

test('a debit of this period that lies near no bill at all pays the one of this period', () => {
  expect(split(cost({ dueDay: 28 }), ['2027-01-10'])).toEqual([0, 100000]); // 13 days late
  expect(split(cost({ dueDay: null }), ['2027-01-15'])).toEqual([0, 100000]); // no day known: it is read as the 1st
  expect(split(cost({ dueDay: 28 }), ['2026-12-16'])).toEqual([100000, 0]); // of the period before
});

test('a quarterly or yearly bill: 14 days', () => {
  const water = cost({ cadence: 'quarterly', dueDay: 26, dueMonth: 12 });
  expect(split(water, ['2026-12-12'])).toEqual([0, 100000]);
  expect(split(water, ['2026-12-11'])).toEqual([100000, 0]);
  expect(split(cost({ cadence: 'yearly', dueDay: 23, dueMonth: 1 }), ['2027-01-30'])).toEqual([0, 100000]); // a period that is over, looked at later
});

test('a debit outside the contract is a bill of its own period, and paid', () => {
  expect(split(cost({ dueDay: 3, endDate: '2026-12-31' }), ['2027-01-02'])).toEqual([0, 100000]);
  expect(split(cost({ endDate: '2026-12-01' }), ['2027-01-23'])).toEqual([0, 100000]); // whichever day it was for
  expect(split(cost({ dueDay: 3, endDate: '2026-12-01' }), [])).toEqual([0, 0]);
});

test("a partner's line is paid by the settle-ups, and inputs without the debits go by the ids", () => {
  const theirs = cost({ id: -5 });
  expect(split(theirs, [], DEC, { paidCommitmentIds: [-5] })).toEqual([0, 100000]);
  expect(split(theirs, [])).toEqual([100000, 0]);
  expect(split(cost(), [], DEC, { paidCommitmentIds: [1], debitDays: undefined })).toEqual([0, 100000]);
});
