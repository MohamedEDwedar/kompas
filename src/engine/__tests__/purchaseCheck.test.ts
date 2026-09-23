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

// Fix round 1, item 4: edge cases.
test('€ 0 always fits, with 0 days of allowance', () => {
  const r = purchaseCheck({ amountCents: 0, safeCents: 41230, perDayCents: 3748, left: 11 });
  expect(r.word).toBe('fits');
  expect(r.daysOfAllowance).toBe(0);
});

test('a category with no budget set (limit 0) is immediately over for any spend', () => {
  const r = purchaseCheck({ amountCents: 500, safeCents: 41230, perDayCents: 3748, left: 11, category: { spentCents: 0, limitCents: 0, label: 'Overig' } });
  expect(r.word).toBe('tight');
  expect(r.categoryAfterCents).toBe(500);
});

test('perDayCents of 0 (e.g. 0 days left) never divides by zero', () => {
  const r = purchaseCheck({ amountCents: 2000, safeCents: 41230, perDayCents: 0, left: 11 });
  expect(r.daysOfAllowance).toBe(0);
  expect(Number.isFinite(r.perDayAfterCents)).toBe(true);
  expect(Number.isNaN(r.perDayAfterCents)).toBe(false);
});

// A negative amountCents can only reach purchaseCheck from a caller bug (AmountInput never produces
// one); clamped to 0 rather than let it inflate safe-to-spend or shrink a category's spend.
test('a negative amount clamps to 0 (fits, 0 days, no change to category spend)', () => {
  const r = purchaseCheck({ amountCents: -8000, safeCents: 41230, perDayCents: 3748, left: 11, category: { spentCents: 9600, limitCents: 15000, label: 'Kleding' } });
  expect(r.word).toBe('fits');
  expect(r.daysOfAllowance).toBe(0);
  expect(r.categoryAfterCents).toBe(9600);
});
