import { cycleFor } from '../cycle';
import { cycleQuantities, reserveOf, type CommitmentRow, type CycleInputs } from '../budget';

// Clarity C6, ruling F-1: a quarterly or yearly bill counts as set aside a little every period. In its first year part of that was never set aside:
// that part counts in the bill's own period, or Left to spend offers money the bill still needs.
const period = (n: number) => cycleFor(24, new Date(Date.UTC(2026, 11 + n, 10, 12))); // 1: 24 Dec 2026 – 23 Jan 2027, the period of the update
const cost = (o: object = {}) => ({ id: 20, label: 'Autoverzekering', amountCents: 60000, cadence: 'yearly', dueDay: 10, dueMonth: 1, categoryKey: 'verzekeringen', reserveSince: '2026-12-25', ...o }) as CommitmentRow;
const quantities = (c: CommitmentRow, n: number, extra: Partial<CycleInputs> = {}) => cycleQuantities({
  cycle: period(n), incomes: [{ id: 1, amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true }], commitments: [c], paidCommitmentIds: [], receivedIncomeCents: 0,
  provisionsMonthlyCents: 0, savingsTargetCents: 0, variableSpentCents: 0, cashCents: 0, pendingWishesCents: 0, instalments: [], liabilitiesCents: 0, balanceNowCents: null, ...extra,
});
/** What a cost takes off Left to spend in period `n`: its row under Fixed costs, and its reserve. */
const taken = (c: CommitmentRow, n: number, extra: Partial<CycleInputs> = {}) => {
  const q = quantities(c, n, extra);
  expect(q.safeCents).toBe(300000 - q.fixedForLeftCents - q.setAsideCents);
  expect(q.fixedForLeft).toEqual(q.fixedForLeftCents ? [{ id: c.id, label: c.label, amountCents: q.fixedForLeftCents }] : []);
  return [q.fixedForLeftCents, q.setAsideCents];
};

test('the periods of this test are those of payday 24', () => {
  expect([period(1).start, period(1).end, period(13).start]).toEqual(['2026-12-24', '2027-01-23', '2027-12-24']);
});

// The bill of 10 January falls in the 1st period, 10 February in the 2nd, 10 May in the 5th, 10 December in the 12th.
test.each<[number, number, number]>([[1, 1, 55000], [2, 2, 50000], [5, 5, 35000], [11, 11, 5000], [12, 12, 0]])('a yearly bill due in period %i after the update: the part not set aside yet counts there, once', (n, dueMonth, part) => {
  const c = cost({ dueMonth });
  expect(taken(c, n)).toEqual([part, 5000]);
  // Up to and including its period the bill has been taken off once in all.
  expect(Array.from({ length: n }, (_, k) => taken(c, k + 1)).flat().reduce((a, x) => a + x, 0)).toBe(60000);
  // Nothing of it in another period, and never again: a year later it has been saved for.
  for (let k = 1; k <= 25; k++) if (k !== n) expect(taken(c, k)).toEqual([0, 5000]);
});

test.each<[string, number, number[]]>([
  ['1st', 1, [6000, 0, 0, 0, 0, 0, 0]], ['2nd', 2, [0, 3000, 0, 0, 0, 0, 0]], ['3rd', 3, [0, 0, 0, 0, 0, 0, 0]],
])('a quarterly bill due in the %s period: two thirds, one third, nothing; from the next one on it has been saved for', (_name, dueMonth, parts) => {
  const c = cost({ cadence: 'quarterly', amountCents: 9000, dueMonth });
  expect(parts.map((_, k) => taken(c, k + 1))).toEqual(parts.map((p) => [p, 3000]));
});

test('after a whole interval nothing is left of it, also of an amount that twelve does not divide', () => {
  const c = cost({ amountCents: 38500, dueMonth: 12 });
  expect(reserveOf(c) * 12).toBeLessThan(38500);
  expect(taken(c, 12)).toEqual([0, 3208]);
});

test('paid or not, it counts in the period of its day; paid early in the period before, it counts there no more than before', () => {
  expect(taken(cost(), 1, { paidCommitmentIds: [20] })).toEqual([55000, 5000]);
  const early = cost({ dueDay: 24 }); // the first day of the second period, debited on 22 January
  expect(taken(early, 1, { paidCommitmentIds: [20] })).toEqual([0, 5000]);
  expect(taken(early, 2)).toEqual([50000, 5000]);
});

test('what the owner typed counts as set aside: less leaves more to count, more leaves less, never below nothing', () => {
  expect(taken(cost({ dueMonth: 2, reserveCents: 2000 }), 2)).toEqual([56000, 2000]);
  expect(taken(cost({ dueMonth: 5, reserveCents: 10000 }), 5)).toEqual([10000, 10000]);
  expect(taken(cost({ dueMonth: 7, reserveCents: 10000 }), 7)).toEqual([0, 10000]);
  expect(taken(cost({ reserveCents: 0 }), 1)).toEqual([60000, 0]); // sets nothing aside: in full, as it was
});

// Ruling W-3: who sets aside less than a share is short every year, not only in the first one.
test('a typed amount below a twelfth or a third is made up for in the bill\'s own period, every year', () => {
  const low = (dueMonth: number) => cost({ dueMonth, reserveCents: 2500 });
  expect(taken(low(5), 5)).toEqual([47500, 2500]);
  for (const n of [12, 24, 36]) expect(taken(low(12), n)).toEqual([30000, 2500]); // 600 less twelve times 25
  expect(taken(low(12), 13)).toEqual([0, 2500]);
  const water = cost({ cadence: 'quarterly', amountCents: 9000, dueMonth: 3, reserveCents: 2000 });
  expect([1, 2, 3, 4, 5, 6, 9, 12].map((n) => taken(water, n)[0])).toEqual([0, 0, 3000, 0, 0, 3000, 3000, 3000]);
  // Also for a cost that was set aside for before the update.
  expect(taken(cost({ amountCents: 38500, reserveCents: 3000, reserveSince: null }), 1)).toEqual([2500, 3000]);
});

test('a typed amount that is the share itself, or more, leaves nothing after a whole interval, whatever the rounding', () => {
  for (const reserveCents of [null, 3208, 3300]) for (const reserveSince of ['2026-12-25', null]) expect(taken(cost({ amountCents: 38500, dueMonth: 12, reserveCents, reserveSince }), 12)[0]).toBe(0);
});

test('counted from the day the cost came into the plan, and from the start of its contract', () => {
  expect(taken(cost({ dueMonth: 5, reserveSince: '2027-03-25' }), 5)).toEqual([50000, 5000]); // in the plan since the fourth period
  expect(taken(cost({ dueMonth: 5, startDate: '2027-03-25' }), 5)).toEqual([50000, 5000]);
  expect(taken(cost({ dueMonth: 5, startDate: '2020-01-01' }), 5)).toEqual([35000, 5000]);
});

test('a period starts on its payday: the day before it belongs to the one before', () => {
  expect(taken(cost({ dueMonth: 2, reserveSince: '2027-01-23' }), 2)).toEqual([50000, 5000]);
  expect(taken(cost({ dueMonth: 2, reserveSince: '2027-01-24' }), 2)).toEqual([55000, 5000]);
});

test('not for a cost that was set aside for before the update, nor for an estimate', () => {
  expect(taken(cost({ reserveSince: null }), 1)).toEqual([0, 5000]);
  expect(taken(cost({ estimate: true }), 1)).toEqual([0, 5000]);
});

test('a period from before the update has the whole bill in its own period', () => {
  expect(taken(cost({ dueMonth: 11 }), -1)).toEqual([55000, 5000]);
});
