import { cycleFor } from '../cycle';
import { cycleQuantities, dueDate, inContract, reserveOf, type CommitmentRow, type CycleInputs } from '../budget';
import { occurrenceFrom } from '../occurrence';
import { inputs as demo, monthly } from '@/test-utils/cycleInputs';

const cycle = cycleFor(24, new Date('2027-03-13T12:00:00+01:00')); // 24 Feb – 23 Mar 2027
const yearly = (o: Partial<CommitmentRow> = {}): CommitmentRow => ({ id: 20, label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryKey: 'wonen', ...o });
const base = (commitments: CommitmentRow[], extra: Partial<CycleInputs> = {}): CycleInputs => ({
  cycle, incomes: [{ id: 1, amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true }], commitments, paidCommitmentIds: [],
  receivedIncomeCents: 300000, provisionsMonthlyCents: 0, savingsTargetCents: 0, variableSpentCents: 0, cashCents: 0, pendingWishesCents: 0, instalments: [], liabilitiesCents: 0, balanceNowCents: null, ...extra,
});

test('reserve: nothing for a monthly cost, a twelfth or a third derived, the owner\'s own figure wins', () => {
  expect(reserveOf(monthly(1, 'Huur', 100000, 1))).toBe(0);
  expect(reserveOf(yearly())).toBe(2000);
  expect(reserveOf(yearly({ cadence: 'quarterly', amountCents: 9000, dueMonth: 3 }))).toBe(3000);
  expect(reserveOf(yearly({ reserveCents: 2500 }))).toBe(2500);
});

test('a yearly cost due this period counts once: its reserve, not also as a fixed cost due', () => {
  const q = cycleQuantities(base([monthly(1, 'Huur', 100000, 1), yearly()]));
  expect(q.fixedDueCents).toBe(124000);       // the Fixed screen still sees what falls due in the period
  expect(q.fixedForLeftCents).toBe(100000);   // Left to spend only the monthly ones
  expect(q.reserveCents).toBe(2000);
  expect(q.setAsideCents).toBe(2000);
  expect(q.safeCents).toBe(300000 - 100000 - 2000);
});

test('a yearly cost not due this period still sets its reserve aside', () => {
  const q = cycleQuantities(base([yearly({ dueMonth: 9 })]));
  expect(q.fixedDueCents).toBe(0);
  expect(q.safeCents).toBe(300000 - 2000);
});

test('a quarterly cost without a month has no due date and still sets a third aside', () => {
  const c = yearly({ cadence: 'quarterly', amountCents: 9000, dueMonth: null });
  expect(dueDate(c, cycle)).toBeNull();
  expect(cycleQuantities(base([c])).reserveCents).toBe(3000);
});

test('an estimate due this period is no bill: only its reserve counts', () => {
  const q = cycleQuantities(base([monthly(1, 'Huur', 100000, 1), yearly({ estimate: true })]));
  expect(q.fixedDueCents).toBe(100000);
  expect(q.fixedPaidCents).toBe(0);
  expect(q.fixedRemainingCents).toBe(100000);
  expect(q.remaining.map((r) => r.id)).toEqual([1]);
  expect(q.setAsideCents).toBe(2000);
  expect(q.safeCents).toBe(300000 - 100000 - 2000);
});

test('a cost ended before the period counts only when its debit came, and then once', () => {
  const ended = { ...monthly(2, 'Netflix', 1200, 6), endDate: '2027-01-31' };
  const unpaid = cycleQuantities(base([ended]));
  expect([unpaid.fixedDueCents, unpaid.remaining, unpaid.safeCents]).toEqual([0, [], 300000]);
  const paid = cycleQuantities(base([ended], { paidCommitmentIds: [2] }));
  expect([paid.fixedDueCents, paid.fixedPaidCents, paid.remaining, paid.safeCents]).toEqual([1200, 1200, [], 298800]);
});

test('a yearly cost whose debit came after its contract ended before the period counts in full, once', () => {
  const ended = yearly({ endDate: '2027-02-01' });
  const paid = cycleQuantities(base([ended], { paidCommitmentIds: [20] }));
  expect([paid.fixedForLeftCents, paid.setAsideCents, paid.safeCents]).toEqual([24000, 0, 276000]);
  const unpaid = cycleQuantities(base([ended]));
  expect([unpaid.fixedDueCents, unpaid.fixedForLeftCents, unpaid.setAsideCents, unpaid.safeCents]).toEqual([0, 0, 0, 300000]);
});

test('a yearly cost whose contract ended inside the period counts its reserve only, also when a later debit is linked', () => {
  const q = cycleQuantities(base([yearly({ endDate: '2027-03-01' })], { paidCommitmentIds: [20] }));
  expect([q.fixedDueCents, q.fixedForLeftCents, q.setAsideCents, q.safeCents]).toEqual([24000, 0, 2000, 298000]);
});

const next = cycleFor(24, new Date('2027-04-10T12:00:00+02:00')); // 24 Mar – 23 Apr 2027

test('an ended yearly cost debited in a period without its due date still counts there, once', () => {
  const ended = yearly({ endDate: '2027-02-01' });
  const paid = cycleQuantities(base([ended], { cycle: next, paidCommitmentIds: [20] }));
  expect([paid.fixedDueCents, paid.fixedForLeftCents, paid.setAsideCents, paid.safeCents, paid.remaining]).toEqual([24000, 24000, 0, 276000, []]);
  expect(cycleQuantities(base([ended], { cycle: next })).safeCents).toBe(300000);
});

test('an ended quarterly cost without a month counts in the period of its debit', () => {
  const ended = yearly({ cadence: 'quarterly', amountCents: 9000, dueMonth: null, endDate: '2027-02-01' });
  const paid = cycleQuantities(base([ended], { paidCommitmentIds: [20] }));
  expect([paid.fixedForLeftCents, paid.setAsideCents, paid.safeCents]).toEqual([9000, 0, 291000]);
  expect(cycleQuantities(base([ended])).safeCents).toBe(300000);
});

test('a reserve of 0 sets nothing aside: the bill counts in full when due, paid or not', () => {
  const none = yearly({ reserveCents: 0 });
  for (const paidCommitmentIds of [[], [20]]) {
    const q = cycleQuantities(base([none], { paidCommitmentIds }));
    expect([q.fixedForLeftCents, q.setAsideCents, q.safeCents]).toEqual([24000, 0, 276000]);
  }
  expect(cycleQuantities(base([yearly({ reserveCents: 0, dueMonth: 9 })])).safeCents).toBe(300000);
});

test('an estimate stays out also with a reserve of 0', () => {
  for (const paidCommitmentIds of [[], [20]]) {
    const q = cycleQuantities(base([yearly({ reserveCents: 0, estimate: true })], { paidCommitmentIds }));
    expect([q.fixedDueCents, q.fixedForLeftCents, q.safeCents]).toEqual([0, 0, 300000]);
  }
});

// A debit in a period without the due date: the nominal date nearest to that period says which bill it paid.
const left = (c: CommitmentRow, in_: CycleInputs['cycle'], paid: boolean) => {
  const q = cycleQuantities(base([c], { cycle: in_, paidCommitmentIds: paid ? [20] : [] }));
  return [q.fixedDueCents, q.fixedForLeftCents, q.setAsideCents, q.safeCents];
};

test('a bill paid just after its period counts there, not again where its debit came', () => {
  const c = yearly({ reserveCents: 0, dueDay: 23 });
  expect(left(c, cycle, false)).toEqual([24000, 24000, 0, 276000]);
  expect(left(c, next, true)).toEqual([0, 0, 0, 300000]);
});

test('a bill paid just before its period counts there, not where its debit came', () => {
  const c = yearly({ reserveCents: 0, dueDay: 26 });
  expect(left(c, cycle, true)).toEqual([0, 0, 0, 300000]);
  expect(left(c, next, false)).toEqual([24000, 24000, 0, 276000]);
});

test('the last bill of a contract, debited after it, was covered by its reserves', () => {
  const c = yearly({ endDate: '2027-03-20' });
  expect(left(c, cycle, false)).toEqual([24000, 0, 2000, 298000]);
  expect(left(c, next, true)).toEqual([0, 0, 0, 300000]);
});

test('a debit before the due date in a period the ended contract still touches: the reserve is all that counts', () => {
  const before = cycleFor(24, new Date('2027-02-10T12:00:00+01:00')); // 24 Jan – 23 Feb 2027, the contract ends inside it
  expect(left(yearly({ endDate: '2027-02-01' }), before, true)).toEqual([0, 0, 2000, 298000]);
});

test('the rows behind fixedForLeftCents, in due-date order', () => {
  const q = cycleQuantities(base([
    monthly(1, 'Huur', 100000, 1), yearly(), yearly({ id: 21, label: 'Oud', amountCents: 12000, dueDay: 2, endDate: '2027-01-31' }), monthly(3, 'Energie', 14500, 28),
  ], { paidCommitmentIds: [21] }));
  expect(q.fixedForLeft).toEqual([{ id: 3, label: 'Energie', amountCents: 14500 }, { id: 1, label: 'Huur', amountCents: 100000 }, { id: 21, label: 'Oud', amountCents: 12000 }]);
  expect(q.fixedForLeftCents).toBe(126500);
});

test('a contract that starts or ended further than the searched months away still gives its occurrence', () => {
  const dec = yearly({ dueMonth: 12 });
  expect(occurrenceFrom({ ...dec, startDate: '2027-12-15' }, '2026-12-07', 1)).toBe('2028-12-12');
  expect(occurrenceFrom({ ...dec, endDate: '2024-12-09' }, '2026-12-20', -1)).toBe('2023-12-12');
});

test('legacy provisions still count and add to the reserve', () => {
  const q = cycleQuantities(base([yearly()], { provisionsMonthlyCents: 5000 }));
  expect(q.setAsideCents).toBe(7000);
});

test('a contract is inclusive at both ends', () => {
  const c = { startDate: '2027-02-01', endDate: '2027-03-12' };
  expect([inContract(c, '2027-01-31'), inContract(c, '2027-02-01'), inContract(c, '2027-03-12'), inContract(c, '2027-03-13')]).toEqual([false, true, true, false]);
  expect(inContract({}, '2099-01-01')).toBe(true);
});

test('a cost is not predicted after its end date nor before its start; its reserve stops with it', () => {
  const ends = monthly(2, 'Netflix', 1200, 6);
  const demoCycle = demo.cycle; // 24 Aug – 23 Sep 2026
  expect(dueDate({ ...ends, endDate: '2026-08-31' }, demoCycle)).toBeNull();      // 6 Sep is after the end
  expect(dueDate({ ...ends, endDate: '2026-09-06' }, demoCycle)).toBe('2026-09-06'); // the end day itself counts
  expect(dueDate({ ...ends, startDate: '2026-10-01' }, demoCycle)).toBeNull();
  expect(occurrenceFrom({ ...ends, endDate: '2026-09-30' }, '2026-09-07', 1)).toBeNull();
  expect(occurrenceFrom({ ...ends, startDate: '2026-10-01' }, '2026-09-07', 1)).toBe('2026-10-06');
  expect(occurrenceFrom({ ...ends, endDate: '2026-07-31' }, '2026-09-07', -1)).toBe('2026-07-06');   // backwards: the last one inside the contract
  expect(occurrenceFrom({ ...ends, startDate: '2026-10-01' }, '2026-09-07', -1)).toBeNull();
  expect(reserveOf(yearly({ endDate: '2027-02-01' }), cycle)).toBe(0);            // ended before the period
  expect(reserveOf(yearly({ endDate: '2027-03-01' }), cycle)).toBe(2000);         // ends inside it
  expect(reserveOf(yearly({ startDate: '2027-04-01' }), cycle)).toBe(0);          // not started
});

// Clarity C8, D-4: a debit that was shared as a payment by itself and belongs to a fixed cost. What the others have of it comes off that cost, in the period of the payment.
describe('the others\' part of a payment for a fixed cost', () => {
  const terms = (c: CommitmentRow, paid = true) => {
    const q = cycleQuantities(base([c], { paidCommitmentIds: paid ? [c.id] : [] }));
    return { left: q.fixedForLeft.map((r) => r.amountCents), due: q.fixedDueCents, paid: q.fixedPaidCents, remaining: q.fixedRemainingCents, onlyNow: q.unreservedCents, safe: q.safeCents };
  };
  test('a monthly cost: the bill of this period at my part, and it is of this period only', () => {
    expect(terms(monthly(3, 'Cleaning', 6000, 6))).toEqual({ left: [6000], due: 6000, paid: 6000, remaining: 0, onlyNow: 0, safe: 294000 });
    expect(terms({ ...monthly(3, 'Cleaning', 6000, 6), othersCents: 3000 })).toEqual({ left: [3000], due: 3000, paid: 3000, remaining: 0, onlyNow: -3000, safe: 297000 });
  });
  test('a yearly cost: its reserve goes on and her part of the bill comes back; one that is not due in this period too', () => {
    expect(terms(yearly({ othersCents: 12000 }))).toEqual({ left: [-12000], due: 12000, paid: 12000, remaining: 0, onlyNow: -12000, safe: 300000 - 2000 + 12000 });
    expect(terms(yearly({ dueMonth: 9, othersCents: 12000 }), false)).toEqual({ left: [-12000], due: -12000, paid: -12000, remaining: 0, onlyNow: -12000, safe: 310000 });
  });
  test('her part is mine again later: that period has it on top of its own bill', () => {
    expect(terms({ ...monthly(3, 'Cleaning', 6000, 6), othersCents: -3000 }, false)).toEqual({ left: [9000], due: 9000, paid: 3000, remaining: 6000, onlyNow: 3000, safe: 291000 });
  });
});
