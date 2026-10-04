import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { categories, shareLinks, wishlist } from '@/data/schema';
import { addWish, decideWish, linkWishTransaction, listWishes, listWishlist } from '@/data/repos/wishlist';
import { setSetting } from '@/data/repos/settings';
import { wishAdapter } from '../adapters/wish';
import { createHouseholdRow, setSharedType } from '../repo';
import { NOW, outbox, setPrivate } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async () => undefined }) }));

// The real wish adapter is registered by adapters/index (imported through the repo); the fake from testHelpers is not used here.
async function household() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: NOW });
  await setSharedType(t.db, 'wish', true);
  return t;
}
const ctx = { author: 'x', now: NOW };

test('a wish edit makes one outbox record per changed field; a private wish makes none; the transaction id never leaves', async () => {
  const { db } = await household();
  const id = await addWish(db, { label: 'Bike', amountCents: 40000 }, NOW);
  expect((await outbox(db)).map((r) => JSON.parse(r.record).field).sort()).toEqual(['_created', 'amountCents', 'categoryKey', 'createdAt', 'label', 'status', 'url'].sort());
  await setPrivate(db, id, true);
  const before = (await outbox(db)).length;
  await decideWish(db, id, 'dropped', NOW);
  expect((await outbox(db)).length).toBe(before);
  const id2 = await addWish(db, { label: 'Tent', amountCents: 9000 }, NOW);
  await db.run(sql`pragma foreign_keys = off`); // native has no FK pragma; 77 is only a marker
  await linkWishTransaction(db, id2, 77, NOW);
  const all = JSON.stringify(await outbox(db));
  expect(all).not.toMatch(/transactionId|\\"value\\":77|"77"/);
  expect((await outbox(db)).map((r) => JSON.parse(r.record)).filter((r) => r.field === 'status' && r.value === 'bought')).toHaveLength(1);
});

test('wait records nothing (decideAfter is per phone); bought records status and decidedAt', async () => {
  const { db } = await household();
  const id = await addWish(db, { label: 'Lamp', amountCents: 4000 }, NOW);
  const n = (await outbox(db)).length;
  await decideWish(db, id, 'wait', NOW);
  expect((await outbox(db)).length).toBe(n);
  await decideWish(db, id, 'bought', NOW);
  // the earlier unsent 'status' record gives way to the new one (one row per field)
  const rows = (await outbox(db)).map((r) => JSON.parse(r.record));
  expect(rows.filter((r) => r.field === 'status').map((r) => r.value)).toEqual(['bought']);
  expect(rows.filter((r) => r.field === 'decidedAt')).toHaveLength(1);
  expect(rows).toHaveLength(n + 1);
  expect((await db.select({ u: wishlist.updatedAt }).from(wishlist).where(eq(wishlist.id, id)))[0].u).toBe(NOW.toISOString());
});

test('applying an incoming wish record writes the row and no outbox record', async () => {
  const { db } = await household();
  const n = (await outbox(db)).length;
  const r = await wishAdapter.apply(db, 'w1', { label: 'Bike', amountCents: 40000, status: 'parked' }, ctx);
  expect((await listWishlist(db)).map((w) => w.label)).toEqual(['Bike']);
  expect((await outbox(db)).length).toBe(n);
  expect(r.area).toBe('plan');
  expect((await db.select().from(shareLinks))[0]).toMatchObject({ entityType: 'wish', localId: r.localId, shareId: 'w1' });
});

test('a received decideAfter is ignored and computed from the local cooling-off; an unknown categoryKey stores null; a second apply updates', async () => {
  const { db } = await household();
  await setSetting(db, 'wishlist.cooloff_days', 3);
  const r = await wishAdapter.apply(db, 'w2', { label: 'Boek', amountCents: 2000, decideAfter: '2030-01-01', categoryKey: 'nope' }, ctx);
  const [w] = await listWishes(db);
  expect([w.decideAfter, w.categoryId]).toEqual(['2026-10-07', null]);
  const [cat] = await db.insert(categories).values({ name: 'Fun', key: 'fun', kind: 'variable' }).returning({ id: categories.id, key: categories.key });
  const again = await wishAdapter.apply(db, 'w2', { categoryKey: cat.key, status: 'bought', decidedAt: '2026-10-05' }, ctx);
  expect(again.localId).toBe(r.localId);
  const [u] = await listWishes(db);
  expect([u.categoryId, u.status, u.decidedAt, u.label, u.decideAfter]).toEqual([cat.id, 'bought', '2026-10-05', 'Boek', '2026-10-07']);
  expect(await wishAdapter.read(db, r.localId)).toMatchObject({ categoryKey: cat.key, decidedAt: '2026-10-05' });
  await wishAdapter.remove(db, r.localId, ctx);
  expect(await listWishes(db)).toEqual([]);
});
