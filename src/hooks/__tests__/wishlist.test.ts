import { buildWishlist } from '../useWishlist';

// Phase 6b Task 5: bought and dropped wishes leave the list; a row carries what WishDecide shows.
test('only parked wishes are listed and counted, each with its decide props', () => {
  const base = { categoryKey: 'kleding', createdAt: '2026-09-06T08:00:00.000Z', fitsOn: null, yourCents: null, goalId: null };
  const m = buildWishlist({ now: new Date('2026-09-13T12:00:00+02:00'), lang: 'nl', wishlist: [
    { id: 1, label: 'Sneakers', amountCents: 8000, decideAfter: '2026-09-13', status: 'parked', ...base },
    { id: 2, label: 'Jas', amountCents: 9000, decideAfter: '2026-09-10', status: 'bought', ...base },
    { id: 3, label: 'Lamp', amountCents: 4000, decideAfter: '2026-09-20', status: 'parked', ...base, categoryKey: null },
  ] });
  expect(m.meta).toBe('€ 120 in wensen');
  expect(m.items.map((i) => [i.id, i.status.text, i.decide])).toEqual([
    [1, 'beslis nu', { wishId: 1, label: 'Sneakers', amountCents: 8000, categoryKey: 'kleding', createdAt: '2026-09-06T08:00:00.000Z', fitsOn: null, yourCents: null, goalId: null }],
    [3, 'beslis over 7 dagen', { wishId: 3, label: 'Lamp', amountCents: 4000, categoryKey: null, createdAt: '2026-09-06T08:00:00.000Z', fitsOn: null, yourCents: null, goalId: null }],
  ]);
});
