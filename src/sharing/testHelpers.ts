import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { wishlist, shareOutbox } from '@/data/schema';
import { registerAdapter } from './adapters';
import { memoryCarrier } from './carriers/memory';
import type { Carrier } from './carriers/types';
import { confirmJoin, confirmPairing, createHousehold, inviteCode, joinFromQr, pendingJoin } from './household';
import { createHouseholdRow, getHousehold, setSharedType } from './repo';
import { runShareSync } from './sync';
import type { SharedType } from './records';

export const NOW = new Date('2026-10-04T10:00:00.000Z');
/** A household that existed before the first shared occurrence of these tests (pair2's joinedAt). */
export const EARLY = new Date('2026-09-01T09:00:00.000Z');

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

// Two-phone helper. A test file's jest.mock of the secure store reads `phoneStore()`:
//   getSecret: async (k) => require('../testHelpers').phoneStore().get(k) ?? null
export interface Phone { db: Db; store: Map<string, string>; memberId?: string }
let active = new Map<string, string>();
export const phoneStore = (): Map<string, string> => active;
export const phone = (): Phone => ({ ...makeTestDb(), store: new Map() });
export const on = <T,>(p: Phone, fn: () => Promise<T>): Promise<T> => { active = p.store; return fn(); };

export async function pairInto(creator: Phone, joiner: Phone, carrier: Carrier, now = NOW, types: SharedType[] = ['wish']) {
  const inv = await on(creator, () => inviteCode(creator.db, now));
  const joined = await on(joiner, () => joinFromQr(joiner.db, inv.qrPayload, 'Sara', carrier, now));
  const pend = await on(creator, () => pendingJoin(creator.db, carrier, now));
  await on(creator, () => confirmJoin(creator.db, pend!.pendingId, carrier, now));
  await on(joiner, () => confirmPairing(joiner.db, joined.code, carrier, now));
  for (const ty of types) await on(joiner, () => setSharedType(joiner.db, ty, true));
}

/** Two phones in one household ('Home', creator Sam, joiner Sara) with `types` on, over one carrier, joined at `joinedAt` (a split's occurrences before that are not theirs). lo is the phone that compacts. */
export async function pair2(types: SharedType[] = ['wish'], joinedAt: Date = NOW) {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', joinedAt));
  for (const ty of types) await on(a, () => setSharedType(a.db, ty, true));
  await pairInto(a, b, carrier, new Date(joinedAt.getTime() + 60_000), types); // later than the creator
  for (const p of [a, b]) p.memberId = (await on(p, () => getHousehold(p.db)))!.myMemberId;
  const [lo, hi] = a.memberId! < b.memberId! ? [a, b] : [b, a];
  return { a, b, carrier, lo, hi };
}

export const syncBoth = async (a: Phone, b: Phone, carrier: Carrier, now = NOW): Promise<void> => {
  for (const p of [a, b, a]) await on(p, () => runShareSync(p.db, carrier, now));
};
