import { closeCycle } from '../cycleClose';
import { cycleQuantities } from '../budget';
import { demoCycle, inputs } from '@/test-utils/cycleInputs';

test('the summary holds planned vs actual per category, income variance and savings moved', () => {
  const s = closeCycle(cycleQuantities({ ...inputs, receivedIncomeCents: 325000 }), demoCycle, [
    { categoryKey: 'boodschappen', label: 'Boodschappen', limitCents: 48000, spentCents: 54020 },
    { categoryKey: 'overig', label: 'Overig', limitCents: null, spentCents: 2200 },
  ], 25000);
  expect(s).toMatchObject({ version: 1, start: '2026-08-24', end: '2026-09-23' });
  expect(s.income).toEqual({ expectedCents: 330000, receivedCents: 325000, varianceCents: -5000 });
  expect(s.fixed).toEqual({ dueCents: 173100, paidCents: 58100 });
  expect(s.variable.byCategory.map((c) => [c.key, c.deltaCents])).toEqual([['boodschappen', 6020], ['overig', null]]);
  expect(s.variable.plannedCents).toBe(48000);
  expect(s.variable.spentCents).toBe(56220);
  expect(s.savings).toEqual({ targetCents: 25000, movedCents: 25000 });
});
