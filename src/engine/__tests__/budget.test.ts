import { cycleFor } from '../cycle';
import { monthlyFixedCents, safeToSpend, paceStatus } from '../budget';

const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));

test('spec §11.2: 3300 − 1830 − 165 − 250 − 642,70 = 412,30 → € 37,48/day', () => {
  const r = safeToSpend({ incomeCents: 330000, fixedDueCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableSpentCents: 64270, cycle });
  expect(r.safeCents).toBe(41230);
  expect(r.perDayCents).toBe(3748);
  expect(r.perDayEuros).toBe(37);
});

test('negative safe-to-spend floors the daily allowance at zero, safeCents stays signed', () => {
  const r = safeToSpend({ incomeCents: 330000, fixedDueCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableSpentCents: 113910, cycle });
  expect(r.safeCents).toBe(-8410);
  expect(r.perDayCents).toBe(0);
  expect(r.perDayEuros).toBe(0);
});

test('pace status follows the prototype rule', () => {
  expect(paceStatus(31200, 48000, cycle)).toBe('fine');   // 0.65 vs 0.677+0.05
  expect(paceStatus(9600, 9000, cycle)).toBe('over');
  expect(paceStatus(9600, 12000, cycle)).toBe('tight');   // 0.80 > 0.727
});

test('pace status with a zero or negative limit', () => {
  expect(paceStatus(0, 0, cycle)).toBe('fine');
  expect(paceStatus(100, 0, cycle)).toBe('over');
  expect(paceStatus(100, -500, cycle)).toBe('over');
  expect(paceStatus(0, -500, cycle)).toBe('fine');
});

// Phase 3 Task 2: §11.2 cycle quantities, due dates, projection and commitment risk.
import { cycleQuantities, dueDate, projection, commitmentRisks, type CommitmentRow } from '../budget';

import { demoCycle, inputs } from '@/test-utils/cycleInputs';

test('§11.2 quantities on the demo cycle', () => {
  const q = cycleQuantities(inputs);
  expect(q.incomeExpectedCents).toBe(330000);
  // The ten rows listed here sum to € 1.731 (the plan's € 1.830 is the demo fixture's 14 commitments).
  expect(q.fixedDueCents).toBe(173100);
  expect(q.fixedRemainingCents).toBe(115000);
  expect(q.remaining.map((r) => [r.label, r.dueDate])).toEqual([['Huur', '2026-08-24']]);
  expect(q.safeCents).toBe(330000 - 173100 - 16500 - 25000 - 64270); // 51130
  expect(q.perDayCents).toBe(Math.round(51130 / 11)); // 4648
});
test('quarterly and yearly commitments count only in the cycle containing their due date', () => {
  const y: CommitmentRow = { id: 11, label: 'Waterschap', amountCents: 21200, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryKey: 'wonen' };
  expect(dueDate(y, demoCycle)).toBeNull();
  expect(dueDate(y, cycleFor(24, new Date('2027-03-13T12:00:00+01:00')))).toBe('2027-03-12');
  expect(dueDate({ ...y, cadence: 'quarterly', dueMonth: 3 }, demoCycle)).toBe('2026-09-12'); // Mar, Jun, Sep, Dec
  expect(dueDate({ ...y, cadence: 'quarterly', dueMonth: 2 }, demoCycle)).toBe('2026-08-12' < demoCycle.start ? null : '2026-08-12');
});
test('cash and pending purchases add to variable spend; the allowance is never negative', () => {
  const q = cycleQuantities({ ...inputs, cashCents: 2000, pendingWishesCents: 10300, variableSpentCents: 300000 });
  expect(q.variableSpentCents).toBe(312300);
  expect(q.safeCents).toBeLessThan(0);
  expect(q.perDayCents).toBe(0);
});
test('projection and commitment risk', () => {
  const q = cycleQuantities(inputs);
  expect(projection(q, 181240).endBalanceCents).toBe(181240 - 115000 - 4648 * 11);
  expect(commitmentRisks(q, 181240)).toEqual([]);
  expect(commitmentRisks(q, 100000)).toEqual([{ id: 1, shortCents: 115000 - (100000 - 4648 * 11) }]);
});
test('once-off income is not expected', () => {
  const q = cycleQuantities({ ...inputs, incomes: [...inputs.incomes, { id: 2, amountCents: 5000, cadence: 'once', dayOfMonth: 1, month: null, isPrimary: false }] });
  expect(q.incomeExpectedCents).toBe(330000);
});

test('instalments due in the cycle lower the free amount, once, and are listed', () => {
  const base = cycleQuantities(inputs);
  const q = cycleQuantities({ ...inputs, instalments: [{ label: 'Klarna · bol.com', date: '2026-09-18', amountCents: 10300 }, { label: 'Riverty', date: '2026-09-20', amountCents: 2000 }] });
  expect(q.instalmentsDueCents).toBe(12300);
  expect(q.safeCents).toBe(base.safeCents - 12300);
  expect(q.instalments.map((i) => i.label)).toEqual(['Klarna · bol.com', 'Riverty']);
  expect(base.instalmentsDueCents).toBe(0);
});
test('safeToSpend takes the instalments off like any other due amount', () => {
  const a = { incomeCents: 330000, fixedDueCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableSpentCents: 64270, cycle };
  expect(safeToSpend({ ...a, instalmentsDueCents: 10300 }).safeCents).toBe(safeToSpend(a).safeCents - 10300);
});

describe('the fixed costs of a month', () => {
  test('a quarterly cost counts for a third, a yearly one for a twelfth, an estimate not at all', () => {
    expect(monthlyFixedCents([{ amountCents: 100000, cadence: 'monthly' }, { amountCents: 30000, cadence: 'quarterly' }, { amountCents: 12000, cadence: 'yearly' }])).toBe(111000);
    expect(monthlyFixedCents([{ amountCents: 100000, cadence: 'monthly', estimate: false }, { amountCents: 48000, cadence: 'yearly', estimate: true }])).toBe(100000);
  });
  test('whole cents, rounded once for all of them; none is nothing', () => {
    expect(monthlyFixedCents([{ amountCents: 100, cadence: 'quarterly' }, { amountCents: 100, cadence: 'quarterly' }])).toBe(67); // 33,33 and 33,33
    expect(monthlyFixedCents([])).toBe(0);
  });
});
