import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { wishlist, shareOutbox } from '@/data/schema';
import { registerAdapter } from './adapters';
import { createHouseholdRow, setSharedType } from './repo';
import type { SharedType } from './records';

export const NOW = new Date('2026-10-04T10:00:00.000Z');

/** A test adapter: wish reads its own row (private flag included); purchase reads a fixed merchant. */
export function testAdapter(type: SharedType) {
  return registerAdapter({
    type,
    read: async (d, id) => (type === 'wish' ? ((await d.select().from(wishlist).where(eq(wishlist.id, id)))[0] ?? null) : { merchant: 'Lidl' }),
    isPrivate: async (d, id) => type === 'wish' && (((await d.select({ p: wishlist.private }).from(wishlist).where(eq(wishlist.id, id)))[0]?.p ?? 0) === 1),
    apply: async () => ({ localId: 1, area: 'plan' }),
    remove: async () => ({ area: 'plan' }),
  });
}

export async function householdDb(o: { types: SharedType[] }) {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: NOW });
  for (const ty of o.types) { testAdapter(ty); await setSharedType(t.db, ty, true); }
  return t;
}

export const addTestWish = async (db: Db): Promise<number> =>
  (await db.insert(wishlist).values({ label: 'Bike', amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' }).returning({ id: wishlist.id }))[0].id;
export const setPrivate = (db: Db, id: number, p: boolean) => db.update(wishlist).set({ private: p ? 1 : 0 }).where(eq(wishlist.id, id));
export const outbox = (db: Db) => db.select().from(shareOutbox);
