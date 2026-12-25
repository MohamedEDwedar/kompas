import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, commitments, purchases, receipts, transactions } from '@/data/schema';
import { createList } from '@/data/repos/shopping';
import type { SplitPurchase } from '@/components/sheets/ShareSplit';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { buildLedgers, unlinkedTotals } from '@/services/stores/purchases';
import { addMember, createHouseholdRow, setSharedType } from '@/sharing/repo';
import { listSplits, refundSplit, removeSplit, setSplit } from '@/data/repos/split';
import { setShareDefault } from '@/sharing/defaults';
import { setShared } from '@/sharing/shareTarget';
import { loadSharedSwitch, type SharedSwitch } from '../useSharedSwitch';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({ getSecret: async () => null, setSecret: async () => undefined, deleteSecret: async () => undefined }))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });
const NOW = new Date('2026-10-04T10:00:00.000Z');
const ME = 'a'.repeat(32), SARA = 'b'.repeat(32);
const CYCLE = { start: '2026-09-24', end: '2026-10-23', days: 30, elapsed: 10, left: 20, nextPayday: '2026-10-24' };
const LIST = (name: string) => ({ name, rhythm: 'week' as const, startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['ah'] });

async function setup(withHousehold = true, withPurchase = true) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  if (withHousehold) {
    await createHouseholdRow(db, { name: 'Thuis', myMemberId: ME, now: NOW });
    await addMember(db, { id: ME, name: 'Mohamed', color: 'brand', publicKey: 'x', joinedAt: '2026-10-01T00:00:00.000Z' });
    await addMember(db, { id: SARA, name: 'Sara', color: 'vers', publicKey: 'x', joinedAt: '2026-10-02T00:00:00.000Z' });
  }
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const cat = (await db.select().from(categories).where(eq(categories.key, 'boodschappen')))[0].id;
  const { inserted } = await insertTransactions(db, [{ accountId, bookingDate: '2026-09-12', amountCents: -6742, currency: 'EUR', descriptionRaw: 'BEA, Betaalpas Albert Heijn,PAS123', merchantKey: 'name:albert heijn', displayName: 'Albert Heijn', categoryId: cat, source: 'camt', dedupeHash: 'h1', needsReview: 0, createdAt: 't' }]);
  const tx = inserted[0];
  const p = withPurchase ? (await db.insert(purchases).values({ source: 'manual', merchant: 'Albert Heijn', merchantKey: 'name:albert heijn', purchasedAt: '2026-09-12', totalCents: 6742, status: 'matched', transactionId: tx, createdAt: 't' }).returning({ id: purchases.id }))[0].id : 0;
  return { db, p, tx };
}
const purchaseCount = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await db.select().from(purchases)).length;

const of = (db: Awaited<ReturnType<typeof setup>>['db'], tx: number) => loadSharedSwitch(db, { kind: 'transaction', id: tx });
const purchaseOf = (s: Awaited<ReturnType<typeof loadSharedSwitch>>) => ((s as SharedSwitch).edit as { purchase: SplitPurchase }).purchase;

test('no household: nothing; a credit and a private purchase have no switch, and the page learns why', async () => {
  const a = await setup(false);
  expect(await of(a.db, a.tx)).toBeNull();
  const t = await setup();
  await t.db.update(transactions).set({ amountCents: 500 });
  expect(await of(t.db, t.tx)).toEqual({ why: 'credit' });
  await t.db.update(transactions).set({ amountCents: -500 });
  await t.db.update(purchases).set({ private: 1 });
  expect(await of(t.db, t.tx)).toEqual({ why: 'private' });
});

test('off it says who could see it; on it gives your part, the ratio and what the sheet changes', async () => {
  const { db, p, tx } = await setup();
  expect(await of(db, tx)).toEqual({ on: false, others: ['Sara'], sees: 'shop', share: null, edit: null });
  await setSplit(db, { kind: 'purchase', attachedId: p, label: 'Albert Heijn', amountCents: 6742, payerId: ME, mode: 'equal', shares: { [ME]: 3371, [SARA]: 3371 }, purchaseShareId: 'd'.repeat(32), since: '2026-09-12' }, NOW);
  const on = await of(db, tx);
  expect(on).toMatchObject({ on: true, sees: 'shop', share: { cents: 3371, ratio: '50 / 50' } });
  expect(purchaseOf(on)).toEqual({ attachedId: p, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12', purchaseShareId: 'd'.repeat(32), current: { mode: 'equal', percents: undefined } });
});

test('looking at a card payment without a purchase row makes none; switching it on makes one, divided by the default of its category', async () => {
  const { db, tx } = await setup(true, false);
  expect(await of(db, tx)).toMatchObject({ on: false });
  expect(await purchaseCount(db)).toBe(0);
  await setShareDefault(db, 'boodschappen', { mode: 'custom', percents: { [ME]: 75, [SARA]: 25 } });
  await setShared(db, { kind: 'transaction', id: tx }, true, {}, NOW);
  expect(await purchaseCount(db)).toBe(1);
  const on = (await of(db, tx)) as SharedSwitch;
  expect(on.share).toEqual({ cents: 5057, ratio: '75 / 25' });
  expect(on.edit).toMatchObject({ purchase: { current: { mode: 'custom', percents: { [ME]: 75, [SARA]: 25 } } } });
  expect(on.edit!.fromDefault).toBe((await db.select().from(categories).where(eq(categories.key, 'boodschappen')))[0].name);
});

test('a fixed cost: your part of the bill, and the sheet has its terms and the day sharing began', async () => {
  const { db } = await setup();
  const categoryId = (await db.select().from(categories).where(eq(categories.key, 'wonen')))[0].id;
  const [{ id }] = await db.insert(commitments).values({ label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  const target = { kind: 'commitment', id } as const;
  expect(await loadSharedSwitch(db, target)).toEqual({ on: false, others: ['Sara'], sees: 'cost', share: null, edit: null });
  await setShared(db, target, true, {}, NOW);
  expect(await loadSharedSwitch(db, target)).toMatchObject({
    on: true, sees: 'cost', share: { cents: 49500, ratio: '50 / 50' }, edit: { cost: { attachedId: id, label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryKey: 'wonen', current: { mode: 'equal', since: '2026-10-04' } } },
  });
});

test('a list that is off says whose lists come here in return, only while this phone shares none and only with one partner (H-4)', async () => {
  const { db } = await setup();
  const [a, b] = [await createList(db, LIST('Week'), NOW), await createList(db, LIST('Party'), NOW)];
  expect(await loadSharedSwitch(db, { kind: 'list', id: a })).toEqual({ on: false, others: ['Sara'], sees: 'list', share: null, edit: null, comesToo: 'Sara' });
  await setShared(db, { kind: 'list', id: a }, true, {}, NOW);
  expect(await loadSharedSwitch(db, { kind: 'list', id: a })).toEqual({ on: true, others: ['Sara'], sees: 'list', share: null, edit: null });
  expect(await loadSharedSwitch(db, { kind: 'list', id: b })).not.toHaveProperty('comesToo');
  await setSharedType(db, 'list', false);
  expect(await loadSharedSwitch(db, { kind: 'list', id: b })).toHaveProperty('comesToo', 'Sara');
});

test('on Save the purchase is made once, own, public, matched and linked, and changes no total: cycle spend, pending sum and the store ledger are as before', async () => {
  const { db, tx } = await setup(true, false);
  const snap = async () => ({
    inputs: JSON.stringify((({ variableSpentCents, receivedIncomeCents, pendingWishesCents, cashCents }) => ({ variableSpentCents, receivedIncomeCents, pendingWishesCents, cashCents }))(await loadCycleInputs(db, CYCLE as never) as never)),
    // The store's money: bank rows no document points at plus its ledger. Linking moves the row from the first to the second, the sum stays.
    storeCents: (() => { const t = new Map<string, number>(); return t; })(),
  });
  const stores = async () => {
    const t = new Map<string, number>();
    for (const u of await unlinkedTotals(db, { cycle: CYCLE, year: { from: '2026-01-01', to: '2026-12-31' } })) t.set(u.key, (t.get(u.key) ?? 0) + u.allCents);
    for (const [k, l] of await buildLedgers(db)) t.set(k, (t.get(k) ?? 0) + l.purchases.reduce((a, x) => a + x.cents, 0));
    return [...t];
  };
  const before = { ...(await snap()), stores: await stores() };
  const id = await ensurePurchaseForTransaction(db, tx, NOW);
  expect(await ensurePurchaseForTransaction(db, tx, NOW)).toBe(id); // once
  const [row] = await db.select().from(purchases);
  expect(row).toMatchObject({ origin: 'own', private: 0, status: 'matched', transactionId: tx, merchant: 'Albert Heijn', totalCents: 6742, purchasedAt: '2026-09-12' });
  expect({ ...(await snap()), stores: await stores() }).toEqual(before);
  await expect(ensurePurchaseForTransaction(db, 99999, NOW)).rejects.toThrow();
});

test('SEC1: a debit paid by account (an iban: key, no display name) goes as "Payment": the switch says so before, and the purchase made for it has no IBAN', async () => {
  const { db, tx } = await setup(true, false);
  await db.update(transactions).set({ merchantKey: 'iban:NL91ABNA0417164300', displayName: null }).where(eq(transactions.id, tx));
  expect(await of(db, tx)).toMatchObject({ on: false, sees: 'person' });
  await setShared(db, { kind: 'transaction', id: tx }, true, {}, NOW);
  expect((await db.select().from(purchases))[0].merchant).toBe('Payment');
  const on = await of(db, tx);
  expect(on).toMatchObject({ on: true, sees: 'person' });
  expect(purchaseOf(on)).toMatchObject({ label: 'Payment', person: true });
});

describe('C8: one payment has one split', () => {
  const half = (attachedId: number) => ({ kind: 'purchase' as const, attachedId, label: 'Albert Heijn', amountCents: 6742, payerId: ME, mode: 'equal' as const, shares: { [ME]: 3371, [SARA]: 3371 }, purchaseShareId: 'd'.repeat(32), since: '2026-09-12' });
  test('a debit whose receipt was shared shows that split, and so does the receipt', async () => {
    const { db, tx } = await setup(true, false);
    const [{ id: receiptId }] = await db.insert(receipts).values({ source: 'photo', merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 6742, status: 'confirmed', transactionId: tx, createdAt: 't' }).returning({ id: receipts.id });
    const [{ id: p }] = await db.insert(purchases).values({ source: 'manual', merchant: 'Albert Heijn', merchantKey: 'name:albert heijn', purchasedAt: '2026-09-12', totalCents: 6742, status: 'matched', receiptId, dedupeHash: 'rc', createdAt: 't' }).returning({ id: purchases.id });
    await setSplit(db, half(p), NOW);
    for (const target of [{ kind: 'transaction', id: tx }, { kind: 'receipt', id: receiptId }] as const) {
      const v = await loadSharedSwitch(db, target);
      expect(v).toMatchObject({ on: true, share: { cents: 3371, ratio: '50 / 50' } });
      expect(purchaseOf(v)).toMatchObject({ attachedId: p, purchaseShareId: 'd'.repeat(32) });
    }
  });

  test('after money came back it shows what is left of it, and the sheet opens on that amount', async () => {
    const { db, p, tx } = await setup();
    await setSplit(db, half(p), NOW);
    await refundSplit(db, { transactionId: tx }, { cents: 742, day: '2026-10-03' }, NOW);
    const v = await of(db, tx);
    expect(v).toMatchObject({ share: { cents: 3000, ratio: '50 / 50' } });
    expect(purchaseOf(v).amountCents).toBe(6000);
  });

  test('one that is no longer shared is off, like any other', async () => {
    const { db, p, tx } = await setup();
    await setSplit(db, half(p), NOW);
    await removeSplit(db, (await listSplits(db))[0].shareId!, new Date('2026-10-09T10:00:00.000Z'));
    expect(await of(db, tx)).toEqual({ on: false, others: ['Sara'], sees: 'shop', share: null, edit: null });
  });
});
