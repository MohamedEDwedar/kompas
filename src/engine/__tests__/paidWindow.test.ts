import { debitPays, paidWindowDays } from '../paidWindow';

// T5-f: a debit pays a monthly cost within 7 days of its due day, a quarterly or yearly one within 14, either side.
test.each([['monthly', 7], ['quarterly', 14], ['yearly', 14]] as const)('%s: %d days either way, the last day in and the first out', (cadence, days) => {
  expect(paidWindowDays(cadence)).toBe(days);
  const due = '2026-10-23';
  const at = (n: number) => new Date(Date.UTC(2026, 9, 23 + n)).toISOString().slice(0, 10);
  expect(debitPays(at(-days), due, cadence)).toBe(true);
  expect(debitPays(at(days), due, cadence)).toBe(true);
  expect(debitPays(at(-days - 1), due, cadence)).toBe(false);
  expect(debitPays(at(days + 1), due, cadence)).toBe(false);
});
