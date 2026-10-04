import { makeTestDb } from '@/data/__tests__/testDb';
import { addWish, decideWish, listWishes } from '../wishlist';
import { setSetting } from '../settings';
import { alerts, shareOutbox, wishlist } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { loadCycleInputs } from '../engineInputs';

// Phase 6b Task 4: the Wish sheet parks, the WishDecide sheet decides.
const NOW = new Date('2026-09-13T10:00:00+02:00');

test('parking stores the wish with its decide date; € 250 or more waits 14 days; the cooling-off setting counts', async () => {
  const { db } = makeTestDb();
  const a = await addWish(db, { label: 'Sneakers', amountCents: 8000, url: 'https://zalando.nl/x' }, NOW);
  const b = await addWish(db, { label: 'Fiets', amountCents: 45000 }, NOW);
  await setSetting(db, 'wishlist.cooloff_days', 3);
  const c = await addWish(db, { label: 'Boek', amountCents: 2000 }, NOW);
  expect((await listWishes(db)).map((w) => [w.id, w.decideAfter, w.status, w.url])).toEqual([
    [a, '2026-09-20', 'parked', 'https://zalando.nl/x'],
    [b, '2026-09-27', 'parked', null],
    [c, '2026-09-16', 'parked', null],
  ]);
});

test('bought and let go close the wish; wait moves its decide date a week', async () => {
  const { db } = makeTestDb();
  const a = await addWish(db, { label: 'Sneakers', amountCents: 8000 }, NOW);
  const b = await addWish(db, { label: 'Jas', amountCents: 9000 }, NOW);
  const c = await addWish(db, { label: 'Lamp', amountCents: 4000 }, NOW);
  await decideWish(db, a, 'bought', NOW);
  await decideWish(db, b, 'dropped', NOW);
  expect(await decideWish(db, c, 'wait', NOW)).toBe('2026-09-27');
  expect((await listWishes(db)).map((w) => [w.status, w.decidedAt != null, w.decideAfter])).toEqual([
    ['bought', true, '2026-09-20'],
    ['dropped', true, '2026-09-20'],
    ['parked', false, '2026-09-27'],
  ]);
});

test('deciding drops the wish\'s reminder that has not fired yet', async () => {
  const { db } = makeTestDb();
  const a = await addWish(db, { label: 'Sneakers', amountCents: 8000 }, NOW);
  await db.insert(alerts).values({ kind: 'wish_decide', severity: 'info', dedupeKey: `wish_decide:${a}:2026-09-20`, payloadJson: '{}', createdAt: NOW.toISOString(), scheduledFor: '2026-09-20T18:00:00' });
  await decideWish(db, a, 'wait', NOW);
  expect(await db.select().from(alerts)).toEqual([]);
});

// Phase 6b Task 5: "Gekocht" lowers safe-to-spend at once; once the debit is linked, the debit counts instead.
test('a wish bought by hand this cycle is a pending purchase until its debit is linked', async () => {
  const { db } = makeTestDb();
  const cycle = { start: '2026-08-24', end: '2026-09-23', days: 31, left: 11 } as Parameters<typeof loadCycleInputs>[1];
  const a = await addWish(db, { label: 'Sneakers', amountCents: 8000 }, NOW);
  const b = await addWish(db, { label: 'Jas', amountCents: 9000 }, NOW);
  await decideWish(db, a, 'bought', NOW);
  await decideWish(db, b, 'dropped', NOW);
  expect((await loadCycleInputs(db, cycle)).pendingPurchasesCents).toBe(8000);
  await db.update(wishlist).set({ transactionId: null, decidedAt: '2026-08-01T10:00:00.000Z' }).where(eq(wishlist.id, a)); // bought last cycle
  expect((await loadCycleInputs(db, cycle)).pendingPurchasesCents).toBe(0);
});

test('without a household the wish repo records nothing and still stamps updated_at', async () => {
  const { db } = makeTestDb();
  const id = await addWish(db, { label: 'Fiets', amountCents: 45000 }, NOW);
  await decideWish(db, id, 'dropped', NOW);
  expect((await db.select().from(shareOutbox)).length).toBe(0);
  expect((await db.select({ u: wishlist.updatedAt }).from(wishlist))[0].u).toBe(NOW.toISOString());
});
