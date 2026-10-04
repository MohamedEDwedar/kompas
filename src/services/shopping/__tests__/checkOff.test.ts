import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt, replaceReceiptItems, type NewReceiptItem } from '@/data/repos/receipts';
import { addItem, closeList, createList, listItems, updateItem } from '@/data/repos/shopping';
import { checkListsFromReceipts } from '../checkOff';

const NOW = new Date('2026-10-02T08:00:00Z');
type Db = ReturnType<typeof makeTestDb>['db'];
type Line = { name: string; productId?: number; lineTotalCents: number; discountCents: number };

async function shoppingDb() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories);
  const P_MELK = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const P_BROOD = await upsertProduct(db, 'Brood', sub.id, 'pc');
  const list = await createList(db, { name: 'Groceries', rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: [] }, NOW);
  const melk = await addItem(db, { listId: list, text: 'melk', productId: P_MELK, origin: 'typed' }, NOW);
  return { db, P_MELK, P_BROOD, list, melk };
}
const asNew = (items: Line[]): NewReceiptItem[] => items.map((i) => ({ name: i.name, qty: 1, unitPriceCents: null, lineTotalCents: i.lineTotalCents, discountCents: i.discountCents }));
async function addReceipt(db: Db, r: { source: string; purchasedAt: string; items: Line[] }) {
  const out = await insertReceipt(db, { source: r.source, merchant: 'Shop', store: null, purchasedAt: r.purchasedAt, totalCents: 0, imagePath: null, rawJson: null, status: 'parsed' }, asNew(r.items));
  for (const [n, i] of r.items.entries()) if (i.productId) await setLineProduct(db, out.itemIds[n], i.productId);
  return out;
}
async function setLineProduct(db: Db, id: number, productId: number) { await db.update(receiptItems).set({ productId }).where(eq(receiptItems.id, id)); }
async function rewriteItems(db: Db, receiptId: number, items: Line[]) {
  const before = (await db.select({ id: receiptItems.id }).from(receiptItems).where(eq(receiptItems.receiptId, receiptId))).map((r) => r.id);
  await replaceReceiptItems(db, receiptId, { totalCents: 0, rawJson: '{}', rawSource: null, status: 'parsed' }, asNew(items));
  const after = (await db.select({ id: receiptItems.id }).from(receiptItems).where(eq(receiptItems.receiptId, receiptId))).map((r) => r.id);
  return { itemIds: after.filter((id) => !before.includes(id)) };
}
const itemOf = async (db: Db, list: number, text: string) => (await listItems(db, list)).find((i) => i.text === text)!;

test('a receipt with a listed product checks the item and sets paid and receipt item', async () => {
  const { db, P_MELK, list } = await shoppingDb();
  const r = await addReceipt(db, { source: 'lidl', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'MELK HV', productId: P_MELK, lineTotalCents: 119, discountCents: 0 }] });
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(1);
  expect(await itemOf(db, list, 'melk')).toMatchObject({ checked: 1, paidCents: 119, receiptItemId: r.itemIds[0] });
});

test('Review Focus 2: repair re-writes the items; the tick survives, the next pass re-points and replaces the amount, never doubles', async () => {
  const { db, P_MELK, list } = await shoppingDb();
  const r = await addReceipt(db, { source: 'ah', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'MELK', productId: P_MELK, lineTotalCents: 119, discountCents: 20 }] });
  await checkListsFromReceipts(db, [r.id], NOW);
  expect(await itemOf(db, list, 'melk')).toMatchObject({ checked: 1, paidCents: 99, receiptItemId: r.itemIds[0] });
  const fresh = await rewriteItems(db, r.id, [{ name: 'Halfvolle melk', lineTotalCents: 119, discountCents: 20 }]);
  expect(await itemOf(db, list, 'melk')).toMatchObject({ checked: 1, paidCents: 99, receiptItemId: null });
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(0);
  await setLineProduct(db, fresh.itemIds[0], P_MELK);
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(1);
  expect(await itemOf(db, list, 'melk')).toMatchObject({ checked: 1, paidCents: 99, receiptItemId: fresh.itemIds[0] });
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(0);
});

test('two receipt lines of one product sum; the first line is the receipt item', async () => {
  const { db, P_MELK, list } = await shoppingDb();
  const r = await addReceipt(db, { source: 'ah', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'a', productId: P_MELK, lineTotalCents: 100, discountCents: 10 }, { name: 'b', productId: P_MELK, lineTotalCents: 119, discountCents: 0 }] });
  await checkListsFromReceipts(db, [r.id], NOW);
  expect(await itemOf(db, list, 'melk')).toMatchObject({ checked: 1, paidCents: 209, receiptItemId: r.itemIds[0] });
});

test('a receipt line feeds one item only; the second item of the product is left', async () => {
  const { db, P_MELK, list } = await shoppingDb();
  await addItem(db, { listId: list, text: 'melk 2', productId: P_MELK, origin: 'typed' }, NOW);
  const r = await addReceipt(db, { source: 'ah', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'a', productId: P_MELK, lineTotalCents: 100, discountCents: 0 }] });
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(1);
  expect(await itemOf(db, list, 'melk 2')).toMatchObject({ checked: 0, paidCents: null, receiptItemId: null });
});

test('a receipt dated before the list starts checks nothing', async () => {
  const { db, P_MELK, list } = await shoppingDb();
  const r = await addReceipt(db, { source: 'ah', purchasedAt: '2026-09-27T10:00:00Z', items: [{ name: 'a', productId: P_MELK, lineTotalCents: 100, discountCents: 0 }] });
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(0);
  expect((await itemOf(db, list, 'melk')).checked).toBe(0);
});

test('a list closed 5 days ago is left alone, one closed 2 days ago is still ticked', async () => {
  const { db, P_MELK, list } = await shoppingDb();
  const r = await addReceipt(db, { source: 'ah', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'a', productId: P_MELK, lineTotalCents: 100, discountCents: 0 }] });
  await closeList(db, list, 'done', new Date('2026-09-27T08:00:00Z'));
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(0);
  await closeList(db, list, 'done', new Date('2026-09-30T08:00:00Z'));
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(1);
});

test('an item with no product is never touched; a hand tick keeps checkedAt and gains paidCents', async () => {
  const { db, P_MELK, list, melk } = await shoppingDb();
  await addItem(db, { listId: list, text: 'free', productId: null, origin: 'typed' }, NOW);
  await updateItem(db, melk, { checked: 1, checkedAt: '2026-09-30T00:00:00.000Z' }, NOW);
  const r = await addReceipt(db, { source: 'ah', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'a', productId: P_MELK, lineTotalCents: 100, discountCents: 0 }, { name: 'free', lineTotalCents: 50, discountCents: 0 }] });
  await checkListsFromReceipts(db, [r.id], NOW);
  expect(await itemOf(db, list, 'melk')).toMatchObject({ checked: 1, checkedAt: '2026-09-30T00:00:00.000Z', paidCents: 100 });
  expect(await itemOf(db, list, 'free')).toMatchObject({ checked: 0, paidCents: null });
});

test('no receipts: nothing to do', async () => {
  const { db } = await shoppingDb();
  expect(await checkListsFromReceipts(db, [], NOW)).toBe(0);
});

test('C12: a line of the product classified later joins the linked item (amount recomputed) and is not taken by a second item', async () => {
  const { db, P_MELK, list } = await shoppingDb();
  await addItem(db, { listId: list, text: 'melk 2', productId: P_MELK, origin: 'typed' }, NOW);
  const r = await addReceipt(db, { source: 'ah', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'a', productId: P_MELK, lineTotalCents: 100, discountCents: 0 }, { name: 'b', lineTotalCents: 119, discountCents: 0 }] });
  await checkListsFromReceipts(db, [r.id], NOW);
  expect(await itemOf(db, list, 'melk')).toMatchObject({ paidCents: 100, receiptItemId: r.itemIds[0] });
  await setLineProduct(db, r.itemIds[1], P_MELK);
  await checkListsFromReceipts(db, [r.id], NOW);
  expect(await itemOf(db, list, 'melk')).toMatchObject({ paidCents: 219, receiptItemId: r.itemIds[0] });
  expect(await itemOf(db, list, 'melk 2')).toMatchObject({ checked: 0, paidCents: null, receiptItemId: null });
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(0);
});
