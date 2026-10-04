import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount, insertTransactions } from '../import';
import { receiptItems, receipts, transactions } from '../../schema';
import { addItem, confirmReceipt, countSameNameNorm, deleteReceipt, getReceipt, insertManualReceipt, insertReceipt, linkReceipt, listUnlinkedAround, listUnlinkedReceipts, setReceiptStore, updateItem } from '../receipts';

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [{ accountId, bookingDate: '2026-09-12', amountCents: -1047, currency: 'EUR', descriptionRaw: 'LIDL', merchantKey: 'name:LIDL', source: 'camt', dedupeHash: 'x', needsReview: 0, createdAt: 't' }]);
  const base = { source: 'photo' as const, store: null, totalCents: 1047, imagePath: 'file:///r.jpg', rawJson: '{}', status: 'parsed' as const };
  const a = await insertReceipt(db, { ...base, merchant: 'Lidl', purchasedAt: '2026-09-12' }, [{ name: 'HV MELK 2L', qty: 1, unitPriceCents: 229, lineTotalCents: 229, discountCents: 0 }, { name: 'Bonus', qty: 1, unitPriceCents: null, lineTotalCents: -50, discountCents: 50 }]);
  const b = await insertReceipt(db, { ...base, merchant: 'AH', purchasedAt: '2026-09-01' }, [{ name: 'hv melk 1l', qty: 1, unitPriceCents: 119, lineTotalCents: 119, discountCents: 0 }]);
  return { db, txId: inserted[0], a, b };
}

test('getReceipt gives each item its id and review flag, and the receipt its status', async () => {
  const { db, a } = await setup();
  const r = (await getReceipt(db, a.id))!;
  expect(r.status).toBe('parsed');
  expect(r.items.map((i) => [i.id, i.name, i.needsReview, i.discount])).toEqual([[a.itemIds[0], 'HV MELK 2L', false, false], [a.itemIds[1], 'Bonus', false, true]]);
});

test('an item edit keeps the receipt; a new item starts empty', async () => {
  const { db, a } = await setup();
  await updateItem(db, a.itemIds[0], { name: 'HV MELK 1L', lineTotalCents: 119 });
  const id = await addItem(db, a.id);
  const r = (await getReceipt(db, a.id))!;
  expect(r.items.map((i) => [i.name, i.priceCents])).toEqual([['HV MELK 1L', 119], ['Bonus', -50], ['', 0]]);
  expect(r.items[2].id).toBe(id);
});

// Shops repair Task 6: an edited line is recognisable, so the store-receipt repair never replaces the owner's work.
test('an item edit marks the line as the owner\'s', async () => {
  const { db, a } = await setup();
  await updateItem(db, a.itemIds[0], { name: 'HV MELK 1L', lineTotalCents: 119 });
  const rows = await db.select({ id: receiptItems.id, kindSource: receiptItems.kindSource }).from(receiptItems).where(eq(receiptItems.receiptId, a.id));
  expect(rows.map((r) => [r.id, r.kindSource])).toEqual([[a.itemIds[0], 'manual'], [a.itemIds[1], null]]);
});

test('countSameNameNorm counts the other items with the same normalised name', async () => {
  const { db, a } = await setup();
  expect(await countSameNameNorm(db, a.itemIds[0])).toBe(1); // "hv melk 1l" on the AH receipt
  expect(await countSameNameNorm(db, a.itemIds[1])).toBe(0);
});

test('confirm sets the status; delete removes the items, the link and returns the image path', async () => {
  const { db, a, txId } = await setup();
  await confirmReceipt(db, a.id);
  expect((await getReceipt(db, a.id))!.status).toBe('confirmed');
  await linkReceipt(db, a.id, txId, 1);
  expect(await deleteReceipt(db, a.id)).toEqual({ imagePath: 'file:///r.jpg' });
  expect(await getReceipt(db, a.id)).toBeNull();
  expect(await db.select().from(receiptItems).where(eq(receiptItems.receiptId, a.id))).toEqual([]);
  expect((await db.select().from(transactions))[0].receiptId).toBeNull();
  expect(await db.select().from(receipts)).toHaveLength(1);
});

test('listUnlinkedAround gives unlinked receipts within ±days of a date', async () => {
  const { db, a, txId } = await setup();
  expect((await listUnlinkedAround(db, '2026-09-13', 3)).map((r) => r.merchant)).toEqual(['Lidl']);
  expect((await listUnlinkedAround(db, '2026-09-02', 3)).map((r) => r.merchant)).toEqual(['AH']);
  await linkReceipt(db, a.id, txId, 1);
  expect(await listUnlinkedAround(db, '2026-09-13', 3)).toEqual([]);
});

test('a manual receipt keeps the photo, starts empty and its total follows its lines', async () => {
  const { db } = await setup();
  const { insertManualReceipt } = require('../receipts');
  const id = await insertManualReceipt(db, 'file:///m.jpg', '2026-09-13');
  expect(await getReceipt(db, id)).toMatchObject({ merchant: '', purchasedAt: '2026-09-13', totalCents: 0, status: 'needs_review', imagePath: 'file:///m.jpg', items: [] });
  const line = await addItem(db, id);
  await updateItem(db, line, { name: 'Brood', lineTotalCents: 249 });
  expect((await getReceipt(db, id))!.totalCents).toBe(249);
  // A parsed receipt keeps the total printed on it.
  const { a } = { a: (await db.select().from(receipts))[0] };
  await updateItem(db, (await getReceipt(db, a.id))!.items[0].id, { name: 'HV MELK 2L', lineTotalCents: 1 });
  expect((await getReceipt(db, a.id))!.totalCents).toBe(1047);
});

test('itemEditContext: the item subcategory, its product aliases and the same-named items', async () => {
  const { db, a } = await setup();
  const { itemEditContext, subcategoryByName, upsertProduct, upsertAlias } = require('../products');
  const zuivel = await subcategoryByName(db, 'boodschappen', 'Zuivel & eieren');
  const melk = await upsertProduct(db, 'halfvolle melk', zuivel, 'l');
  await upsertAlias(db, 'halfvolle melk', melk, null, 'llm');
  await upsertAlias(db, 'biologisch halfvolle melk', melk, null, 'llm');
  await db.update(receiptItems).set({ productId: melk, subcategoryId: zuivel }).where(eq(receiptItems.id, a.itemIds[0]));
  expect(await itemEditContext(db, a.itemIds[0])).toEqual({ subcategory: 'Zuivel & eieren', aliasCount: 2, sameName: 1 });
  expect(await itemEditContext(db, a.itemIds[1])).toEqual({ subcategory: null, aliasCount: 0, sameName: 0 });
});

test('setReceiptStore names a hand-typed receipt: store name and town, trimmed; empty stays unnamed', async () => {
  const { db } = makeTestDb();
  const id = await insertManualReceipt(db, null, '2026-09-12');
  await setReceiptStore(db, id, { merchant: '  Bakkerij Van Dijk ', store: ' Veghel ' });
  expect(await getReceipt(db, id)).toEqual(expect.objectContaining({ merchant: 'Bakkerij Van Dijk', store: 'Veghel' }));
  await setReceiptStore(db, id, { merchant: '', store: '' });
  expect(await getReceipt(db, id)).toEqual(expect.objectContaining({ merchant: '', store: null }));
});

// Final review: one grouped count, and the store's raw reply (raw_source) is not read into lists.
test('listUnlinkedReceipts counts the lines of each receipt, 0 for an empty one, without reading raw_source', async () => {
  const { db, a, b } = await setup();
  const { id: empty } = await insertReceipt(db, { source: 'photo', store: null, totalCents: 0, imagePath: null, rawJson: '{}', rawSource: '<html/>', status: 'parsed', merchant: 'Jumbo', purchasedAt: '2026-09-03' }, []);
  const rows = await listUnlinkedReceipts(db);
  expect(Object.fromEntries(rows.map((r) => [r.id, r.itemCount]))).toEqual({ [a.id]: 2, [b.id]: 1, [empty]: 0 });
  expect(rows.every((r) => !('rawSource' in r))).toBe(true);
});

test('insertReceipt refuses a source the registry does not know', async () => {
  const { db } = makeTestDb();
  await expect(insertReceipt(db, { source: 'plus', merchant: 'Plus', store: null, purchasedAt: '2026-10-01', totalCents: 100, imagePath: null, rawJson: '{}', status: 'parsed' }, [])).rejects.toThrow(/unknown receipt source/);
});
test('a receipt stored under a source no adapter knows any more still reads with its merchant', async () => {
  const { db, raw } = makeTestDb();
  raw.prepare("insert into receipts (source, merchant, purchased_at, total_cents, status, created_at) values ('oldstore', 'Old Store', '2026-01-01', 100, 'parsed', 't')").run();
  expect((await getReceipt(db, 1))!.merchant).toBe('Old Store');
});
