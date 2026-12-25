import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { setJoint } from '@/data/repos/joint';
import { ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { refundSplit, setSplit } from '@/data/repos/split';
import { accounts, categories, purchases, receipts, shareSplits, transactions, wishlist, shareOutbox } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { registerAdapter } from './adapters';
import { memoryCarrier } from './carriers/memory';
import type { Carrier } from './carriers/types';
import { confirmJoin, confirmPairing, createHousehold, inviteCode, joinFromQr, pendingJoin } from './household';
import { createHouseholdRow, getHousehold, randomHex, setSharedType } from './repo';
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

// Money on two phones (C8): each phone has the taxonomy and one bank account of its own; a purchase is shared as its payer's phone does it.
let made = 0;
export async function seedPhone(p: Phone): Promise<void> {
  await seedTaxonomy(p.db);
  await upsertAccount(p.db, { iban: `NL00ABNA${String(++made).padStart(10, '0')}`, provider: 'camt', currency: 'EUR' });
}

/** Two phones in one household with an account each; a is Sam's ("me" in the cases of C8), b is Sara's. */
export async function twoPhones() {
  const t = await pair2([], EARLY);
  for (const p of [t.a, t.b]) await seedPhone(p);
  return { ...t, A: t.a.memberId!, B: t.b.memberId! };
}

/** A row of the bank (cents below zero: money out). `category`: its key, null for a row nobody has filed. */
export async function bankRow(p: Phone, o: { day: string; cents: number; category: string | null } & Partial<typeof transactions.$inferInsert>): Promise<number> {
  const { day, cents, category, ...rest } = o;
  const [{ id: accountId }] = await p.db.select({ id: accounts.id }).from(accounts).limit(1);
  const categoryId = category == null ? null : (await p.db.select({ id: categories.id }).from(categories).where(eq(categories.key, category)))[0].id;
  const { inserted } = await insertTransactions(p.db, [{
    accountId, bookingDate: day, amountCents: cents, currency: 'EUR', counterpartyName: null, descriptionRaw: 'BEA, Betaalpas Shop,PAS123', merchantKey: 'name:SHOP', displayName: 'Shop',
    source: 'camt', dedupeHash: `row:${++made}`, needsReview: 0, createdAt: 't', categoryId, ...rest,
  }]);
  return inserted[0];
}

/** The account the two have together. */
export const JOINT = 'NL00TEST0000000777';
/** That account on this phone: marked as joint on `since`, not marked yet when left out. A row on it: bankRow with this id as `accountId`. */
export async function jointAccount(p: Phone, since?: string): Promise<number> {
  const id = await upsertAccount(p.db, { iban: JOINT, provider: 'camt', currency: 'EUR' });
  if (since) await setJoint(p.db, id, true, new Date(`${since}T10:00:00Z`));
  return id;
}

/** A receipt with the purchase a split of it hangs on; `transactionId`: the debit it is linked to, none yet when left out. */
export async function receiptToShare(p: Phone, o: { day: string; cents: number; transactionId?: number }): Promise<{ receiptId: number; purchaseId: number }> {
  const [{ id: receiptId }] = await p.db.insert(receipts).values({ source: 'photo', merchant: 'Shop', purchasedAt: o.day, totalCents: o.cents, status: 'confirmed', transactionId: o.transactionId ?? null, createdAt: 't' }).returning({ id: receipts.id });
  const [{ id: purchaseId }] = await p.db.insert(purchases).values({ source: 'manual', merchant: 'Shop', merchantKey: 'name:SHOP', purchasedAt: o.day, totalCents: o.cents, status: 'matched', receiptId, dedupeHash: `split-rc:${receiptId}`, createdAt: 't' }).returning({ id: purchases.id });
  return { receiptId, purchaseId };
}

/** Shares a debit, or the purchase of a receipt: `others` is what each other member owes of `cents`, the rest is the payer's own. Again for the same purchase: its split changes. Returns the split's share id. */
export async function sharePurchase(p: Phone, what: { transactionId: number } | { purchaseId: number }, o: { cents: number; others: Record<string, number>; day: string; category?: string | null }, now = NOW): Promise<string> {
  return on(p, async () => {
    const attachedId = 'purchaseId' in what ? what.purchaseId : await ensurePurchaseForTransaction(p.db, what.transactionId, now);
    const mine = o.cents - Object.values(o.others).reduce((a, c) => a + c, 0);
    const id = await setSplit(p.db, {
      kind: 'purchase', attachedId, label: 'Shop', amountCents: o.cents, payerId: p.memberId!, mode: 'equal', shares: { [p.memberId!]: mine, ...o.others },
      purchaseShareId: randomHex(16), since: o.day, categoryKey: o.category === undefined ? CATEGORY_KEY.groceries : o.category,
    }, now);
    return (await p.db.select({ s: shareSplits.shareId }).from(shareSplits).where(eq(shareSplits.id, id)))[0].s!;
  });
}

/** The same with a third member, Cas, on a phone of their own. */
export async function threePhones() {
  const t = await twoPhones();
  const c = phone();
  await pairInto(t.a, c, t.carrier, new Date(EARLY.getTime() + 120_000), []);
  c.memberId = (await on(c, () => getHousehold(c.db)))!.myMemberId;
  await seedPhone(c);
  const phones = [t.a, t.b, c] as const;
  await syncAll(phones, t.carrier, new Date(EARLY.getTime() + 180_000)); // Sara's phone hears of Cas
  return { ...t, c, C: c.memberId, phones };
}

/** Everyone writes, then everyone has what the others wrote. */
export async function syncAll(phones: readonly Phone[], carrier: Carrier, now = NOW): Promise<void> {
  for (let round = 0; round < 2; round++) for (const p of phones) await on(p, () => runShareSync(p.db, carrier, now));
}

/** Money back for a purchase: the credit on the payer's account, and the refund as the app records it (Task 5b). */
export async function moneyBack(p: Phone, of: { transactionId: number } | { receiptId: number }, o: { day: string; cents: number; category?: string | null }, now = NOW): Promise<number> {
  const credit = await bankRow(p, { day: o.day, cents: o.cents, category: o.category === undefined ? CATEGORY_KEY.refund : o.category });
  await on(p, () => refundSplit(p.db, of, { cents: o.cents, day: o.day }, now));
  return credit;
}
