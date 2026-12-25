import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, purchases, receipts, transactions } from '@/data/schema';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { buildLedgers, unlinkedTotals } from '@/services/stores/purchases';
import { createHouseholdRow, addMember } from '@/sharing/repo';
import { listSplits, refundSplit, removeSplit, setSplit } from '@/data/repos/split';
import { loadTxSplit } from '../useSharingSplit';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({ getSecret: async () => null, setSecret: async () => undefined, deleteSecret: async () => undefined }))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });
const NOW = new Date('2026-10-04T10:00:00.000Z');
const ME = 'a'.repeat(32), SARA = 'b'.repeat(32);
const CYCLE = { start: '2026-09-24', end: '2026-10-23', days: 30, elapsed: 10, left: 20, nextPayday: '2026-10-24' };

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

test('no household, a credit, or a private purchase: nothing to split', async () => {
  const a = await setup(false);
  expect(await loadTxSplit(a.db, a.tx)).toBeNull();
  const t = await setup();
  await t.db.update(transactions).set({ amountCents: 500 });
  expect(await loadTxSplit(t.db, t.tx)).toBeNull();
  await t.db.update(transactions).set({ amountCents: -500 });
  await t.db.update(purchases).set({ private: 1 });
  expect(await loadTxSplit(t.db, t.tx)).toBeNull();
});

test('a purchase behind the row offers the split; once split it gives the ratio, my share and what the other owes', async () => {
  const { db, p, tx } = await setup();
  const before = (await loadTxSplit(db, tx))!;
  expect(before.split).toBeNull();
  expect(before.purchase).toMatchObject({ attachedId: p, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12' });
  await setSplit(db, { kind: 'purchase', attachedId: p, label: 'Albert Heijn', amountCents: 6742, payerId: ME, mode: 'equal', shares: { [ME]: 3371, [SARA]: 3371 }, purchaseShareId: before.purchase.purchaseShareId, since: '2026-09-12' }, NOW);
  const after = (await loadTxSplit(db, tx))!;
  expect(after.split).toEqual({ ratio: '50 / 50', yourShareCents: 3371, owes: [{ name: 'Sara', cents: 3371 }] });
  expect(after.purchase.purchaseShareId).toBe(before.purchase.purchaseShareId);
});

test('a plain card debit with no purchase row is offered too, and reading it creates nothing (a cancelled sheet leaves no row)', async () => {
  const { db, tx } = await setup(true, false);
  const offer = (await loadTxSplit(db, tx))!;
  expect(offer.split).toBeNull();
  expect(offer.purchase).toMatchObject({ attachedId: 0, transactionId: tx, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12' });
  expect(await purchaseCount(db)).toBe(0);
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

test('SEC1: a debit paid by account (an iban: key, no display name) is never labelled with the IBAN, in the offer or the purchase made for it', async () => {
  const { db, tx } = await setup(true, false);
  await db.update(transactions).set({ merchantKey: 'iban:NL91ABNA0417164300', displayName: null }).where(eq(transactions.id, tx));
  expect((await loadTxSplit(db, tx))!.purchase.label).toBe('Payment');
  const id = await ensurePurchaseForTransaction(db, tx, NOW);
  expect((await db.select().from(purchases).where(eq(purchases.id, id)))[0].merchant).toBe('Payment');
});

describe('C8: one payment has one split', () => {
  const half = (attachedId: number) => ({ kind: 'purchase' as const, attachedId, label: 'Albert Heijn', amountCents: 6742, payerId: ME, mode: 'equal' as const, shares: { [ME]: 3371, [SARA]: 3371 }, purchaseShareId: 'd'.repeat(32), since: '2026-09-12' });
  test('a debit whose receipt was shared shows that split, and offers the receipt\'s purchase again: never a second one', async () => {
    const { db, tx } = await setup(true, false);
    const [{ id: receiptId }] = await db.insert(receipts).values({ source: 'photo', merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 6742, status: 'confirmed', transactionId: tx, createdAt: 't' }).returning({ id: receipts.id });
    const [{ id: p }] = await db.insert(purchases).values({ source: 'manual', merchant: 'Albert Heijn', merchantKey: 'name:albert heijn', purchasedAt: '2026-09-12', totalCents: 6742, status: 'matched', receiptId, dedupeHash: `split-rc:${receiptId}`, createdAt: 't' }).returning({ id: purchases.id });
    await setSplit(db, half(p), NOW);
    const v = (await loadTxSplit(db, tx))!;
    expect(v.split).toEqual({ ratio: '50 / 50', yourShareCents: 3371, owes: [{ name: 'Sara', cents: 3371 }] });
    expect(v.purchase).toMatchObject({ attachedId: p, purchaseShareId: 'd'.repeat(32), current: { mode: 'equal' } });
    expect(v.purchase).not.toHaveProperty('transactionId');
  });

  test('after money came back it shows what is left of it, and the sheet opens on that amount', async () => {
    const { db, p, tx } = await setup();
    await setSplit(db, half(p), NOW);
    await refundSplit(db, { transactionId: tx }, { cents: 742, day: '2026-10-03' }, NOW);
    const v = (await loadTxSplit(db, tx))!;
    expect(v.split).toEqual({ ratio: '50 / 50', yourShareCents: 3000, owes: [{ name: 'Sara', cents: 3000 }] });
    expect(v.purchase.amountCents).toBe(6000);
  });

  test('one that is no longer shared is offered like any other, under the same id', async () => {
    const { db, p, tx } = await setup();
    await setSplit(db, half(p), NOW);
    await removeSplit(db, (await listSplits(db))[0].shareId!, new Date('2026-10-09T10:00:00.000Z'));
    const v = (await loadTxSplit(db, tx))!;
    expect(v.split).toBeNull();
    expect(v.purchase).toMatchObject({ attachedId: p, amountCents: 6742, purchaseShareId: 'd'.repeat(32) });
    expect(v.purchase).not.toHaveProperty('current');
  });
});
