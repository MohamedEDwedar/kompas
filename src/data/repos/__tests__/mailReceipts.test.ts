import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { receiptItems, receipts, storeVariants } from '@/data/schema';
import { storeKeyForName } from '@/normalise/merchant';
import { getSetting } from '../settings';
import { deleteReceipt, dismissedReceiptKey, insertMailReceipt, itemKindTotals, listUnlinkedReceipts, mailExternalId, type NewMailReceipt } from '../receipts';

const now = new Date('2026-09-13T12:00:00+02:00');
const order = (o: Partial<NewMailReceipt> = {}): NewMailReceipt => ({
  merchant: 'bol.com', orderId: '1027', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'ideal', messageRef: 'gmail:1:abc', rawJson: '{}',
  items: [{ name: 'Sneakers', qty: 1, lineTotalCents: 8995 }, { name: 'Socks', qty: 1, lineTotalCents: 1305 }], ...o,
});

test('an order mail is a recorded mail receipt with its lines, unlinked, with no note', async () => {
  const { db } = makeTestDb();
  const r = await insertMailReceipt(db, order(), now);
  expect(r).toMatchObject({ created: true });
  const [row] = await db.select().from(receipts);
  expect(row).toMatchObject({ source: 'mail', merchant: 'bol.com', orderId: '1027', totalCents: 10300, status: 'confirmed', transactionId: null, checkNote: null, messageRef: 'gmail:1:abc', paymentMethod: 'ideal', refundedAt: null });
  expect(row.externalId).toBe(mailExternalId(storeKeyForName('bol.com'), '1027', 10300, '2026-09-11'));
  expect(await db.select().from(receiptItems).where(eq(receiptItems.receiptId, row.id))).toHaveLength(2);
  expect((await listUnlinkedReceipts(db)).map((u) => u.id)).toEqual([row.id]);
});

test('the same mail twice is one receipt; the payment mail of the same order (other day, other total) is that receipt too', async () => {
  const { db } = makeTestDb();
  const a = await insertMailReceipt(db, order(), now);
  expect(await insertMailReceipt(db, order(), now)).toEqual({ id: a!.id, created: false, updated: false });
  // Without a newer mail that states the whole order, the stored receipt stays (mailReceiptUpdate.test.ts has the updates).
  expect(await insertMailReceipt(db, order({ purchasedAt: '2026-09-12', totalCents: 11000 }), now)).toEqual({ id: a!.id, created: false, updated: false });
  expect(await db.select().from(receipts)).toHaveLength(1);
  // Another order number, or the same number at another shop, is another receipt.
  expect((await insertMailReceipt(db, order({ orderId: '1028' }), now))!.created).toBe(true);
  expect((await insertMailReceipt(db, order({ merchant: 'Coolblue' }), now))!.created).toBe(true);
});

test('a receipt the owner deleted never comes back from a re-read mail', async () => {
  const { db } = makeTestDb();
  const a = (await insertMailReceipt(db, order(), now))!;
  const id = (await db.select({ x: receipts.externalId }).from(receipts))[0].x!;
  await deleteReceipt(db, a.id);
  expect(await getSetting(db, dismissedReceiptKey(id))).toBe(true);
  expect(await insertMailReceipt(db, order(), now)).toBeNull();
  expect(await db.select().from(receipts)).toHaveLength(0);
});

test('a refunded receipt is not offered to the matcher', async () => {
  const { db } = makeTestDb();
  const a = (await insertMailReceipt(db, order(), now))!;
  await db.update(receipts).set({ refundedAt: '2026-09-14' }).where(eq(receipts.id, a.id));
  expect(await listUnlinkedReceipts(db)).toEqual([]);
});

test('a mail receipt records the shop spelling as a mail variant (not an app one)', async () => {
  const { db } = makeTestDb();
  await insertMailReceipt(db, order(), now);
  const rows = await db.select().from(storeVariants);
  expect(rows.map((v) => [v.rawName, v.source])).toEqual([['bol.com', 'mail']]);
});

test('the grocery kind totals leave the unclassified lines of an order e-mail out', async () => {
  const { db } = makeTestDb();
  await insertMailReceipt(db, order(), now);
  expect(await itemKindTotals(db, '2026-09-01', '2026-09-30')).toEqual([]);
});
