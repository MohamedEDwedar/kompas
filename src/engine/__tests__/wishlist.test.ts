import { comesUp, decideAfter, extendDecide, matchWish, planOfThing, type WishRow } from '../wishlist';

// Phase 6b Task 4 (§15.5): cooling-off and matching a later debit to a parked wish.
const w = (o: Partial<WishRow>): WishRow => ({ id: 1, label: 'Sneakers', amountCents: 8000, categoryId: 6, url: null, createdAt: '2026-09-06', decideAfter: '2026-09-13', status: 'parked', decidedAt: null, transactionId: null, ...o });

test('7 days, 14 days from € 250, a shorter cooling-off setting', () => {
  expect(decideAfter(8000, '2026-09-06')).toBe('2026-09-13');
  expect(decideAfter(24900, '2026-09-13')).toBe('2026-09-20');
  expect(decideAfter(25000, '2026-09-13')).toBe('2026-09-27');
  expect(decideAfter(8000, '2026-09-06', 3)).toBe('2026-09-09');
  expect(decideAfter(30000, '2026-09-06', 3)).toBe('2026-09-20');
});

test('saved from an answer: the payday it fits; a yes after its cooling-off, never before the day that was asked about; else a day that the reminders move (C-64)', () => {
  const day = '2026-10-14', cooledOff = '2026-10-21';
  expect(comesUp({ answer: 'notYet', fitsOn: '2026-10-24', day }, cooledOff)).toEqual({ fitsOn: '2026-10-24', decideAfter: '2026-10-24' });
  expect(comesUp({ answer: 'yes', fitsOn: null, day }, cooledOff)).toEqual({ fitsOn: null, decideAfter: cooledOff });
  expect(comesUp({ answer: 'yes', fitsOn: null, day: '2026-11-01' }, cooledOff)).toEqual({ fitsOn: null, decideAfter: '2026-11-01' });
  for (const answer of ['no', 'notYet'] as const) expect(comesUp({ answer, fitsOn: null, day }, cooledOff)).toEqual({ fitsOn: cooledOff, decideAfter: cooledOff });
});

test('the saving plan of a thing: its name, or a part of it, and its price within 2 % (C-72)', () => {
  const plans = [{ label: 'Red shoes', targetCents: 10000 }, { label: 'Weekend in Rome', targetCents: 200000 }, { label: 'TV', targetCents: 50000 }, { label: 'حذاء جديد', targetCents: 10000 }];
  const found = (name: string, cents: number) => planOfThing(plans, name, cents)?.label;
  expect([found('rome', 200000), found('The weekend in Rome', 204000), found('ROME ', 196000), found('tv', 50000), found('حذاء', 10000)]).toEqual(['Weekend in Rome', 'Weekend in Rome', 'Weekend in Rome', 'TV', 'حذاء جديد']);
  expect([found('Blue shoes', 10000), found('Rome', 204100), found('', 200000), found('  ', 200000), found('Paris', 200000)]).toEqual([undefined, undefined, undefined, undefined, undefined]);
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

test('of several with that name: what was marked bought, the newest first; then one with a saving plan; then the oldest (C-62)', () => {
  const tx = { id: 9, amountCents: -8000, displayName: 'Zalando Sneakers', bookingDate: '2026-09-20' };
  const plain = w({ id: 1 }), other = w({ id: 2 }), plan = w({ id: 3, goalId: 4 });
  const first = w({ id: 4, status: 'bought', decidedAt: '2026-09-15T10:00:00.000Z' }), last = w({ id: 5, status: 'bought', decidedAt: '2026-09-18T10:00:00.000Z' });
  const order = [last, first, plan, plain, other];
  expect(matchWish([plan, w({ id: 1, status: 'bought', decidedAt: '2026-08-10T10:00:00.000Z', createdAt: '2026-08-01' })], tx)?.id).toBe(3); // bought more than a month ago: it counts no more
  for (let k = 0; k < order.length; k++) expect(matchWish([plain, other, plan, first, last].filter((x) => order.indexOf(x) >= k), tx)?.id).toBe(order[k].id);
});
