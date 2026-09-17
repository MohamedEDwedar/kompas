import { cycleFor } from '../cycle';
import { safeToSpend, paceStatus } from '../budget';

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
