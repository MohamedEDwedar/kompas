import { cycleFor } from '../cycle';
import { deriveRemaining, instalmentsDue, scheduleOf, type LiabilityFacts } from '../outstanding';

const cycle = cycleFor(24, new Date('2026-09-27T12:00:00+02:00'), []);
const l = (o: Partial<LiabilityFacts>): LiabilityFacts => ({ id: 1, label: 'Klarna', balanceKnown: true, balanceCents: 10300, instalmentCents: null, dueDay: null, schedule: [], ...o });
const s = (merchant: string, due: string, amountCents: number) => ({ merchant, due, amountCents });

test('the cycle these tests use is 24 Sep – 23 Oct', () => {
  expect([cycle.start, cycle.end]).toEqual(['2026-09-24', '2026-10-23']);
});

test('payments go to the oldest purchase first; the balance never goes below zero', () => {
  const ps = [{ id: 2, amountCents: 5000, createdAt: '2026-09-05T10:00:00Z' }, { id: 1, amountCents: 10000, createdAt: '2026-08-01T10:00:00Z' }];
  expect(deriveRemaining(ps, 12000)).toEqual({ remaining: new Map([[1, 0], [2, 3000]]), balanceCents: 3000 });
  expect(deriveRemaining(ps, 0).balanceCents).toBe(15000);
  expect(deriveRemaining(ps, 99999)).toEqual({ remaining: new Map([[1, 0], [2, 0]]), balanceCents: 0 });
  expect(deriveRemaining([], 500)).toEqual({ remaining: new Map(), balanceCents: 0 });
});

test('a schedule is the mail\'s table, else the plan\'s', () => {
  expect(scheduleOf({ amountCents: 10300, plan: 'in_3', firstDue: '2026-09-11', scheduleJson: '[{"due":"2026-09-20","amountCents":5000},{"due":"2026-10-20","amountCents":5300}]' })).toEqual([{ due: '2026-09-20', amountCents: 5000 }, { due: '2026-10-20', amountCents: 5300 }]);
  expect(scheduleOf({ amountCents: 10300, plan: 'in_3', firstDue: '2026-09-11', scheduleJson: null })).toEqual([{ due: '2026-09-11', amountCents: 3434 }, { due: '2026-10-11', amountCents: 3433 }, { due: '2026-11-10', amountCents: 3433 }]);
  expect(scheduleOf({ amountCents: 20600, plan: 'pay_later_30', firstDue: '2026-09-28', scheduleJson: null })).toEqual([{ due: '2026-09-28', amountCents: 20600 }]);
  expect(scheduleOf({ amountCents: 90000, plan: 'financing', firstDue: null, scheduleJson: null })).toEqual([]);
  expect(scheduleOf({ amountCents: 1000, plan: 'in_3', firstDue: null, scheduleJson: '[]' })).toEqual([]);
});

test('instalments due: the ones inside the cycle, the first and last day included, none outside', () => {
  const facts = [l({ schedule: [s('a', '2026-09-23', 100), s('b', '2026-09-24', 200), s('c', '2026-10-23', 300), s('d', '2026-10-24', 400)] })];
  expect(instalmentsDue(facts, cycle).map((i) => [i.label, i.date, i.amountCents])).toEqual([['Klarna · b', '2026-09-24', 200], ['Klarna · c', '2026-10-23', 300]]);
});

test('without a schedule the learned instalment counts on its due day while something is owed (or unknown); a day past the month\'s end falls on its last day', () => {
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5 })], cycle).map((i) => [i.date, i.amountCents])).toEqual([['2026-10-05', 5000]]);
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 31 })], cycle).map((i) => i.date)).toEqual(['2026-09-30']);
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5, balanceCents: 0 })], cycle)).toEqual([]);                    // paid off
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5, balanceKnown: false, balanceCents: 0 })], cycle)).toHaveLength(1); // balance unknown: still counts
  expect(instalmentsDue([l({ instalmentCents: null, dueDay: 5 })], cycle)).toEqual([]);                                    // amount not learned yet
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: null })], cycle)).toEqual([]);
});

test('a purchase table that has ended gives nothing, also while a balance and a learned instalment remain', () => {
  const ended = l({ instalmentCents: 5000, dueDay: 5, schedule: [s('a', '2026-08-23', 5000), s('a', '2026-09-23', 5000)] });
  expect(instalmentsDue([ended], cycle)).toEqual([]);
});

test('a schedule wins over the learned instalment (the same money is never counted twice) and results are ordered by date', () => {
  const facts = [l({ id: 1, instalmentCents: 9999, dueDay: 5, schedule: [s('x', '2026-10-05', 300)] }), l({ id: 2, label: 'Riverty', instalmentCents: 100, dueDay: 1 })];
  expect(instalmentsDue(facts, cycle).map((i) => [i.label, i.date, i.amountCents])).toEqual([['Riverty', '2026-10-01', 100], ['Klarna · x', '2026-10-05', 300]]);
});
