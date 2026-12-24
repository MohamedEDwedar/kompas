import { makeTestDb } from '@/data/__tests__/testDb';
import { eq } from 'drizzle-orm';
import { seedTaxonomy } from '@/data/seed';
import { subcategoryByName, upsertProduct } from '@/data/repos/products';
import { receiptItems, receipts, purchases, shoppingItems, shoppingLists } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import type { Extraction } from '../extract';
import { recordedMethod, storeOrderReceipt } from '../sync';

const now = new Date('2026-09-13T12:00:00+02:00');
const e = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 6150, currency: 'EUR', payment_method: 'ideal', items: [{ name: 'Desk lamp', qty: 1, line_total_cents: 4650 }], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 1, ...o });
const ref = { messageRef: 'gmail:1:abc', receivedAt: '2026-09-11T08:00:00Z' };

test('an order mail makes a receipt, no purchase and no placeholder', async () => {
  const { db } = makeTestDb();
  const r = await storeOrderReceipt(db, e(), ref, now);
  expect(r).toMatchObject({ created: true });
  expect((await db.select().from(receipts))[0]).toMatchObject({ source: 'mail', merchant: 'bol.com', purchasedAt: '2026-09-11', totalCents: 6150, transactionId: null });
  expect(await db.select().from(purchases)).toHaveLength(0);
});

test('a mail without an order date takes the day it arrived', async () => {
  const { db } = makeTestDb();
  await storeOrderReceipt(db, e({ purchased_at: null }), ref, now);
  expect((await db.select().from(receipts))[0].purchasedAt).toBe('2026-09-11');
});

// Decision 7.2: an uncertain pay-later order is recorded anyway, as pay later.
test('the method a mail is recorded with', () => {
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'ideal', review: true, ask: { debt: 'klarna', direct: 'ideal' } })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'klarna' }, { method: 'klarna', review: true, ask: { debt: 'klarna', direct: 'ideal' } })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'unknown', review: true })).toBe('unknown');
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'klarna', review: false })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'card' }, undefined)).toBe('card');
});

// A later mail about the same order (C10 Task 7): the shopping item the old lines ticked stays ticked once, on the same line.
test('an updated order keeps the ticked shopping item linked and ticks nothing twice', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const lamp = { name: 'Desk lamp', qty: 1, line_total_cents: 4650 };
  const first = (await storeOrderReceipt(db, e({ total_cents: 4650, items: [lamp] }), ref, now))!;
  const [line] = await db.select().from(receiptItems);
  const sub = (await subcategoryByName(db, CATEGORY_KEY.groceries, 'Onbekend'))!;
  const productId = await upsertProduct(db, 'desk lamp', sub, null);
  await db.update(receiptItems).set({ productId, subcategoryId: sub, quantityNorm: 1, unitNorm: 'pc' }).where(eq(receiptItems.id, line.id));
  const [list] = await db.insert(shoppingLists).values({ name: 'List', rhythm: 'week', startsOn: '2026-09-01', endsOn: '2026-09-30', status: 'open', createdAt: now.toISOString(), updatedAt: now.toISOString() }).returning({ id: shoppingLists.id });
  const base = { listId: list.id, text: 'lamp', productId, qty: 1, origin: 'typed' as const, createdAt: now.toISOString(), updatedAt: now.toISOString() };
  await db.insert(shoppingItems).values([base, base]);
  expect(await checkListsFromReceipts(db, [first.id], now)).toBe(1);

  const made = await storeOrderReceipt(db, e({ total_cents: 9300, items: [{ ...lamp, qty: 2, line_total_cents: 9300 }] }), { messageRef: 'gmail:1:def', receivedAt: '2026-09-12T08:00:00Z' }, now);
  expect(made).toEqual({ id: first.id, created: false, updated: true });
  expect((await db.select().from(receiptItems))).toMatchObject([{ id: line.id, qty: 2, lineTotalCents: 9300, productId, quantityNorm: 2 }]);
  const items = await db.select().from(shoppingItems).orderBy(shoppingItems.id);
  expect(items.map((i) => [i.checked, i.receiptItemId, i.paidCents])).toEqual([[1, line.id, 9300], [0, null, null]]);
});
