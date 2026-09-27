import { decideAfter, extendDecide, matchWish, type WishRow } from '../wishlist';

// Phase 6b Task 4 (§15.5): cooling-off and matching a later debit to a parked wish.
const w = (o: Partial<WishRow>): WishRow => ({ id: 1, label: 'Sneakers', amountCents: 8000, categoryId: 6, url: null, createdAt: '2026-09-06', decideAfter: '2026-09-13', status: 'parked', decidedAt: null, transactionId: null, ...o });

test('7 days, 14 days from € 250, a shorter cooling-off setting', () => {
  expect(decideAfter(8000, '2026-09-06')).toBe('2026-09-13');
  expect(decideAfter(24900, '2026-09-13')).toBe('2026-09-20');
  expect(decideAfter(25000, '2026-09-13')).toBe('2026-09-27');
  expect(decideAfter(8000, '2026-09-06', 3)).toBe('2026-09-09');
  expect(decideAfter(30000, '2026-09-06', 3)).toBe('2026-09-20');
});

test('"Nog 7 dagen" moves the decide date a week', () => {
  expect(extendDecide('2026-09-13')).toBe('2026-09-20');
});

test('a debit within 2 % sharing a word with the wish, booked after parking, matches it', () => {
  const tx = { id: 9, amountCents: -7995, displayName: 'Zalando Sneakers', bookingDate: '2026-09-14' };
  expect(matchWish([w({})], tx)?.id).toBe(1);
  expect(matchWish([w({ status: 'dropped' })], tx)).toBeNull();
  expect(matchWish([w({ status: 'bought', transactionId: 4 })], tx)).toBeNull();
  expect(matchWish([w({ status: 'bought' })], tx)?.id).toBe(1); // bought by hand, not linked yet
  expect(matchWish([w({})], { ...tx, amountCents: -5000 })).toBeNull();
  expect(matchWish([w({ createdAt: '2026-09-20' })], tx)).toBeNull();
  expect(matchWish([w({})], { ...tx, displayName: 'Bol.com' })).toBeNull();
  expect(matchWish([w({})], { ...tx, amountCents: 7995 })).toBeNull(); // a refund is not a purchase
});
