import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { categories, purchaseItems, purchases, shareOutbox } from '@/data/schema';
import { dismissPurchase, ensurePurchaseForTransaction, insertPurchase, type PurchaseInput } from '@/data/repos/purchases';
import { createHouseholdRow, setSharedType } from '../repo';
import { purchaseAdapter } from '../adapters/purchase';
import { NOW, outbox } from '../testHelpers';

async function shared() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: NOW });
  await setSharedType(t.db, 'purchase', true);
  return t.db;
}
const mail: PurchaseInput = { source: 'mail', merchant: 'bol.com', merchantKey: 'name:bol', orderId: 'A-1', purchasedAt: '2026-10-01', totalCents: 4999, paymentMethod: 'ideal', categoryId: null, messageRef: 'gmail:abc', rawJson: '{"body":"..."}', dedupeHash: 'h1', items: [{ name: 'Book', qty: 1, lineTotalCents: 4999 }] };
const fields = async (db: Awaited<ReturnType<typeof shared>>) => (await outbox(db)).map((r) => JSON.parse(r.record).field as string);

test('the purchase record never carries a bank, mail or local id field', async () => {
  const db = await shared();
  await insertPurchase(db, mail, NOW);
  const sent = JSON.stringify(await outbox(db));
  for (const f of ['orderId', 'messageRef', 'rawJson', 'dedupeHash', 'merchantKey', 'A-1', 'gmail:abc', 'name:bol', 'ideal']) expect(sent).not.toContain(f);
  expect(sent).toContain('bol.com');
  expect(sent).toContain('Book');
  expect(new Set(await fields(db))).toEqual(new Set(['_created', 'merchant', 'purchasedAt', 'totalCents', 'currency', 'categoryKey', 'items']));
});

test('dismissPurchase records deleted; a private purchase sends nothing', async () => {
  const db = await shared();
  const id = await insertPurchase(db, mail, NOW);
  await db.delete(shareOutbox);
  await dismissPurchase(db, id);
  expect(await fields(db)).toEqual(['_deleted']);
  const p = await insertPurchase(db, { ...mail, dedupeHash: 'h2' }, NOW);
  await db.update(purchases).set({ private: 1 }).where(eq(purchases.id, p));
  await db.delete(shareOutbox);
  await dismissPurchase(db, p);
  expect(await outbox(db)).toHaveLength(0);
});

test('a received purchase is a member row: no ids, no transaction, items replaced, category by key, no echo', async () => {
  const db = await shared();
  const cat = (await db.insert(categories).values({ key: 'boodschappen', name: 'Boodschappen', kind: 'variable' }).returning())[0];
  const ctx = { author: 'me', createdBy: 'p', now: NOW };
  const r = await purchaseAdapter.apply(db, 'abc123', { merchant: 'Lidl', purchasedAt: '2026-10-01', totalCents: 2345, currency: 'EUR', categoryKey: cat.key, items: [{ name: 'Milk', qty: 2, lineTotalCents: 200 }] }, ctx);
  const [row] = await db.select().from(purchases).where(eq(purchases.id, r.localId));
  expect(row).toMatchObject({ origin: 'member', memberId: 'p', source: 'manual', status: 'pending', dedupeHash: null, transactionId: null, shareId: 'abc123', categoryId: cat.id, totalCents: 2345 });
  await purchaseAdapter.apply(db, 'abc123', { totalCents: 3000, categoryKey: 'no-such-key', items: [{ name: 'Bread', qty: 1, lineTotalCents: 300 }] }, ctx);
  expect((await db.select().from(purchases)).length).toBe(1);
  expect((await db.select().from(purchases))[0]).toMatchObject({ totalCents: 3000, categoryId: null });
  expect((await db.select().from(purchaseItems)).map((i) => i.name)).toEqual(['Bread']);
  await purchaseAdapter.remove(db, r.localId, ctx);
  expect(await db.select().from(purchases)).toHaveLength(0);
  expect(await db.select().from(purchaseItems)).toHaveLength(0);
  expect(await outbox(db)).toHaveLength(0);
});

test('COR9: the purchase made so a card debit could be split is never part of the snapshot or the backfill', async () => {
  const db = await shared();
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const tx = (await insertTransactions(db, [{ accountId, bookingDate: '2026-09-12', amountCents: -500, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:ah', displayName: 'AH', source: 'camt', dedupeHash: 'h1', needsReview: 0, createdAt: 't' }])).inserted[0];
  await ensurePurchaseForTransaction(db, tx, NOW);
  const mine = await insertPurchase(db, mail, NOW);
  const ids: number[] = [];
  for await (const id of purchaseAdapter.snapshot!(db)) ids.push(id);
  expect(ids).toEqual([mine]);
});
