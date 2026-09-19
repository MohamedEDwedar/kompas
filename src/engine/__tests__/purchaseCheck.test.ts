import { purchaseCheck } from '../purchaseCheck';

test('€ 80 sneakers against € 412,30 is tight: clothing would be 176 of 150', () => {
  const r = purchaseCheck({ amountCents: 8000, safeCents: 41230, perDayCents: 3748, left: 11, category: { spentCents: 9600, limitCents: 15000, label: 'Kleding' } });
  expect(r.word).toBe('tight');
  expect(r.daysOfAllowance).toBeCloseTo(2.1, 1);
  expect(r.categoryAfterCents).toBe(17600);
});

test('€ 20 coffee with no category fits', () => {
  expect(purchaseCheck({ amountCents: 2000, safeCents: 41230, perDayCents: 3748, left: 11 }).word).toBe('fits');
});

test('€ 500 is over when it exceeds safe-to-spend', () => {
  expect(purchaseCheck({ amountCents: 50000, safeCents: 41230, perDayCents: 3748, left: 11 }).word).toBe('notNow');
});
