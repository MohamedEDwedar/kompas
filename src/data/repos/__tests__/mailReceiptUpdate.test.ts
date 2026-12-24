import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { seedTaxonomy } from '@/data/seed';
import { undoPayLater } from '@/integrations/liabilities/bnplCommon';
import { correctItem } from '@/integrations/receipts/classify';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { storeCatalog } from '@/services/stores/queries';
import { subcategoryByName } from '../products';
import { liabilityPurchases, receiptItems, receipts, transactions } from '@/data/schema';
import { insertTransactions, upsertAccount } from '../import';
import { addPurchase, deleteLiability, deletePurchase, updatePurchase } from '../liabilities';
import { addItem, deleteReceipt, insertMailReceipt, linkReceipt, linkReceiptByOwner, setReceiptStore, updateItem, type NewMailReceipt } from '../receipts';

const now = new Date('2026-09-13T12:00:00+02:00');
type Line = { name: string; qty: number; lineTotalCents: number };
const LAMP: Line = { name: 'Lamp', qty: 1, lineTotalCents: 5000 };
const BULB: Line = { name: 'Bulb', qty: 1, lineTotalCents: 1500 };

/** An order mail as storeOrderReceipt builds it: raw_json is the extraction. `hour` orders the mails in time. */
function mail(o: { orderId?: string | null; merchant?: string; total?: number; items?: Line[]; hour?: number; day?: string } = {}): NewMailReceipt {
  const items = o.items ?? [LAMP];
  const total = o.total ?? items.reduce((a, i) => a + i.lineTotalCents, 0);
  const merchant = o.merchant ?? 'bol.com';
  const orderId = o.orderId === undefined ? 'A-100' : o.orderId;
  return {
    merchant, orderId, purchasedAt: o.day ?? '2026-09-11', totalCents: total, paymentMethod: 'ideal', messageRef: `gmail:1:${o.hour ?? 8}`,
    receivedAt: `2026-09-11T${String(o.hour ?? 8).padStart(2, '0')}:00:00Z`,
    rawJson: JSON.stringify({ merchant, order_id: orderId, total_cents: total, items: items.map((i) => ({ name: i.name, qty: i.qty, line_total_cents: i.lineTotalCents })) }),
    items,
  };
}
const added = (o: Parameters<typeof mail>[0] = {}) => mail({ hour: 9, items: [LAMP, BULB], ...o });

async function setup() {
  const t = makeTestDb();
  const a = (await insertMailReceipt(t.db, mail(), now))!;
  const receipt = async () => (await t.db.select().from(receipts).where(eq(receipts.id, a.id)))[0];
  const lines = async () => (await t.db.select().from(receiptItems).where(eq(receiptItems.receiptId, a.id)).orderBy(receiptItems.id)).map((i) => [i.name, i.qty, i.lineTotalCents]);
  return { ...t, a, receipt, lines };
}
const KEPT = [['Lamp', 1, 5000]];

async function keeps(t: Awaited<ReturnType<typeof setup>>, m: NewMailReceipt) {
  expect(await insertMailReceipt(t.db, m, now)).toEqual({ id: t.a.id, created: false, updated: false });
  expect(await t.db.select().from(receipts)).toHaveLength(1);
}

test('a later mail stating the grown order updates the receipt in place: same row, same lines kept, date and shop unchanged', async () => {
  const t = await setup();
  const before = await t.receipt();
  const [lamp] = await t.db.select().from(receiptItems);
  await t.db.update(receiptItems).set({ subcategoryId: null, itemKind: 'household', kindSource: 'llm' }).where(eq(receiptItems.id, lamp.id));
  expect(await insertMailReceipt(t.db, added({ day: '2026-09-12' }), now)).toEqual({ id: t.a.id, created: false, updated: true });
  expect(await t.lines()).toEqual([['Lamp', 1, 5000], ['Bulb', 1, 1500]]);
  const after = await t.receipt();
  expect(after).toMatchObject({ totalCents: 6500, purchasedAt: '2026-09-11', merchant: 'bol.com', externalId: before.externalId, ownerEditedAt: null, checkNote: null });
  expect(JSON.parse(after.rawJson!).total_cents).toBe(6500);
  expect((await t.db.select().from(receiptItems))[0]).toMatchObject({ id: lamp.id, itemKind: 'household', kindSource: 'llm' });
  // The same mail again, and the first mail again, change nothing.
  await keeps(t, added({ day: '2026-09-12' }));
  await keeps(t, mail());
  expect((await t.receipt()).totalCents).toBe(6500);
});

test.each([
  ['the same mail', mail()],
  ['a notice without lines', mail({ hour: 9, items: [], total: 9900 })],
  ['fewer lines than stated before (partial delivery, cancellation)', mail({ hour: 9, items: [BULB], total: 6500 })],
  ['another product instead of the stated one', mail({ hour: 9, items: [{ name: 'Sofa', qty: 1, lineTotalCents: 9000 }] })],
  ['a stated line restated lower (prices without VAT)', mail({ hour: 9, items: [{ ...LAMP, lineTotalCents: 4132 }], total: 5000 })],
  ['a lower total', mail({ hour: 9, items: [LAMP, BULB], total: 4000 })],
  ['lines that add up to more than the total', mail({ hour: 9, items: [LAMP, { name: 'VAT', qty: 1, lineTotalCents: 868 }], total: 5000 })],
  ['a mail older than the one the receipt came from', mail({ hour: 7, items: [LAMP, BULB] })],
])('keeps: %s', async (_name, m) => {
  const t = await setup();
  await keeps(t, m);
  expect(await t.lines()).toEqual(KEPT);
  expect((await t.receipt()).totalCents).toBe(5000);
});

test('lower quantity of a stated line keeps', async () => {
  const t = await setup();
  await insertMailReceipt(t.db, mail({ hour: 9, items: [{ ...LAMP, qty: 2, lineTotalCents: 10000 }] }), now);
  await keeps(t, mail({ hour: 10, total: 12000 }));
  expect(await t.lines()).toEqual([['Lamp', 2, 10000]]);
});

test.each([
  ['a line edited', (t: Awaited<ReturnType<typeof setup>>) => t.db.select().from(receiptItems).then(([i]) => updateItem(t.db, i.id, { name: 'Desk lamp', lineTotalCents: 5000 }))],
  ['a line added', (t: Awaited<ReturnType<typeof setup>>) => addItem(t.db, t.a.id)],
  ['the shop changed', (t: Awaited<ReturnType<typeof setup>>) => setReceiptStore(t.db, t.a.id, { merchant: 'Blokker', store: 'Veghel' })],
])('the owner edit wins (%s): stamped, and a later mail changes and adds nothing', async (_name, edit) => {
  const t = await setup();
  await edit(t);
  expect((await t.receipt()).ownerEditedAt).not.toBeNull();
  const before = [await t.receipt(), await t.lines()];
  await keeps(t, added());
  expect([await t.receipt(), await t.lines()]).toEqual(before);
});

test('an edit made before the marker existed (no stamp) is still kept', async () => {
  for (const edit of [
    (t: Awaited<ReturnType<typeof setup>>) => t.db.update(receiptItems).set({ name: 'Desk lamp' }),
    (t: Awaited<ReturnType<typeof setup>>) => t.db.update(receiptItems).set({ kindSource: 'manual' }),
    (t: Awaited<ReturnType<typeof setup>>) => t.db.update(receipts).set({ store: 'Veghel' }),
    (t: Awaited<ReturnType<typeof setup>>) => t.db.update(receipts).set({ totalCents: 4500 }), // a partial refund of an order not on the bank
  ]) {
    const t = await setup();
    await edit(t);
    await keeps(t, added());
    expect(await t.db.select().from(receiptItems)).toHaveLength(1);
  }
});

test('a receipt stored before the mail stamp updates only from a mail received after it was recorded', async () => {
  const t = await setup();
  const raw = JSON.parse((await t.receipt()).rawJson!);
  delete raw.mail_received_at;
  await t.db.update(receipts).set({ rawJson: JSON.stringify(raw), createdAt: '2026-09-11T12:00:00.000Z' });
  await keeps(t, added({ hour: 11 }));
  expect((await insertMailReceipt(t.db, added({ hour: 13 }), now))!.updated).toBe(true);
});

test('refunded and pay-later receipts are kept', async () => {
  const refunded = await setup();
  await refunded.db.update(receipts).set({ refundedAt: '2026-09-12' });
  await keeps(refunded, added());

  const later = await setup();
  await seedTaxonomy(later.db);
  const purchase = await addPurchase(later.db, { provider: 'klarna', merchant: 'bol.com', amountCents: 5000, plan: 'pay_later_30', categoryId: null, firstDue: null });
  await later.db.update(liabilityPurchases).set({ receiptId: later.a.id }).where(eq(liabilityPurchases.id, purchase));
  await keeps(later, added());
  // The owner removes the pay-later entry: that is an edit of this order.
  await deletePurchase(later.db, purchase);
  expect((await later.receipt()).ownerEditedAt).not.toBeNull();
});

async function withDebit(cents: number) {
  const t = await setup();
  await seedTaxonomy(t.db);
  const accountId = await upsertAccount(t.db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const tx = (await insertTransactions(t.db, [{ accountId, bookingDate: '2026-09-12', amountCents: -cents, currency: 'EUR', counterpartyName: 'bol', descriptionRaw: 'bol', merchantKey: 'name:bol', displayName: 'bol', source: 'camt', dedupeHash: 'm1', needsReview: 0, createdAt: 't' }])).inserted[0];
  const debit = async () => (await t.db.select().from(transactions).where(eq(transactions.id, tx)))[0];
  return { ...t, tx, debit };
}

test('a new total that no longer equals a weakly matched debit unlinks both sides', async () => {
  const t = await withDebit(5000);
  await linkReceipt(t.db, t.a.id, t.tx, 0.6);
  expect((await insertMailReceipt(t.db, added(), now))!.updated).toBe(true);
  expect(await t.receipt()).toMatchObject({ transactionId: null, matchConfidence: null });
  expect((await t.debit()).receiptId).toBeNull();
});

test('a new total that equals the linked debit keeps the link', async () => {
  const t = await withDebit(6500);
  await linkReceipt(t.db, t.a.id, t.tx, 0.6);
  await insertMailReceipt(t.db, added(), now);
  expect((await t.receipt()).transactionId).toBe(t.tx);
  expect((await t.debit()).receiptId).toBe(t.a.id);
});

test('a link made by hand is an owner edit', async () => {
  const t = await withDebit(5000);
  await linkReceiptByOwner(t.db, t.a.id, t.tx);
  expect((await t.receipt()).ownerEditedAt).not.toBeNull();
  await keeps(t, added());
  expect((await t.receipt()).transactionId).toBe(t.tx);
});

test('the order number matches trimmed and in lower or upper case, per shop', async () => {
  const t = await setup();
  for (const orderId of [' A-100 ', 'a-100']) await keeps(t, mail({ orderId, hour: 9, day: '2026-09-12' }));
  expect((await insertMailReceipt(t.db, mail({ orderId: 'A-101' }), now))!.created).toBe(true);
  expect((await insertMailReceipt(t.db, mail({ merchant: 'Coolblue' }), now))!.created).toBe(true);
});

test.each([null, '', '  ', '-', '---', 'n/a', 'N.V.T.', 'unknown', '[...]', '[num]', 'AB-[tel]', '***123', '000000', '…'])('the placeholder order number %j never matches another order', async (orderId) => {
  const { db } = makeTestDb();
  const a = (await insertMailReceipt(db, mail({ orderId }), now))!;
  const b = (await insertMailReceipt(db, added({ orderId }), now))!;
  expect([b.created, b.updated, b.id === a.id]).toEqual([true, false, false]);
});

test('a deleted receipt stays gone for the same order with another day or total, also after the owner renamed its shop', async () => {
  const t = await setup();
  await setReceiptStore(t.db, t.a.id, { merchant: 'Blokker', store: null });
  await keeps(t, added()); // the mail still names the old shop
  await deleteReceipt(t.db, t.a.id);
  expect(await insertMailReceipt(t.db, added({ day: '2026-09-12' }), now)).toBeNull();
  expect(await insertMailReceipt(t.db, added({ merchant: 'Blokker', orderId: 'a-100' }), now)).toBeNull();
  expect(await t.db.select().from(receipts)).toHaveLength(0);
});

/** What Shops counts in September, over all stores. */
const shops = async (db: Db) => (await storeCatalog(db, { cycle: { start: '2026-09-01', end: '2026-09-30' }, today: '2026-09-13' })).reduce((a, r) => a + r.cycleCents, 0);

test('an order paid by a debit matched by name keeps that link and is counted once, also after it grew', async () => {
  const t = await withDebit(5000);
  await linkReceipt(t.db, t.a.id, t.tx, 1);
  expect(await shops(t.db)).toBe(5000);
  expect((await insertMailReceipt(t.db, added(), now))!.updated).toBe(true);
  expect(await t.receipt()).toMatchObject({ transactionId: t.tx, totalCents: 6500 });
  expect((await t.debit()).receiptId).toBe(t.a.id);
  expect(await t.lines()).toHaveLength(2);
  expect(await shops(t.db)).toBe(5000);
  await insertTransactions(t.db, [{ accountId: (await t.debit()).accountId, bookingDate: '2026-09-13', amountCents: -1500, currency: 'EUR', counterpartyName: 'bol', descriptionRaw: 'bol', merchantKey: 'name:bol', displayName: 'bol', source: 'camt', dedupeHash: 'm2', needsReview: 0, createdAt: 't' }]);
  expect(await shops(t.db)).toBe(6500);
});

// Item 2: redaction can turn a real order number into a placeholder.
test.each(['[num]', '[tel]', '[iban]', '[adres]'])('two redacted mails of one order (%s) give one receipt, counted once', async (orderId) => {
  const { db } = makeTestDb();
  const a = (await insertMailReceipt(db, mail({ orderId }), now))!;
  expect(await insertMailReceipt(db, mail({ orderId, hour: 9, day: '2026-09-13' }), now)).toEqual({ id: a.id, created: false, updated: false });
  expect(await db.select().from(receipts)).toHaveLength(1);
  expect(await shops(db)).toBe(5000);
});

test.each([
  ['another total', mail({ orderId: '[num]', hour: 9, day: '2026-09-13', total: 5500 })],
  ['other lines', mail({ orderId: '[num]', hour: 9, day: '2026-09-13', items: [{ ...LAMP, name: 'Chair' }] })],
  ['another shop', mail({ orderId: '[num]', hour: 9, day: '2026-09-13', merchant: 'Coolblue' })],
  ['another placeholder', mail({ orderId: '[tel]', hour: 9, day: '2026-09-13' })],
  ['more than 7 days later', mail({ orderId: '[num]', hour: 9, day: '2026-09-19' })],
])('a redacted order number with %s is a second receipt', async (_name, m) => {
  const { db } = makeTestDb();
  await insertMailReceipt(db, mail({ orderId: '[num]' }), now);
  expect((await insertMailReceipt(db, m, now))!.created).toBe(true);
  expect(await db.select().from(receipts)).toHaveLength(2);
});

test('redacted orders without lines stay apart: there is nothing to tell them by', async () => {
  const { db } = makeTestDb();
  await insertMailReceipt(db, mail({ orderId: '[num]', items: [], total: 5000 }), now);
  expect((await insertMailReceipt(db, mail({ orderId: '[num]', items: [], total: 5000, day: '2026-09-13' }), now))!.created).toBe(true);
});

// Item 5.
test('a short all-digit order number is one order', async () => {
  const { db } = makeTestDb();
  const a = (await insertMailReceipt(db, mail({ orderId: '87' }), now))!;
  expect(await insertMailReceipt(db, mail({ orderId: '87', hour: 9, day: '2026-09-13' }), now)).toEqual({ id: a.id, created: false, updated: false });
});

test('lines of the same name are paired by their exact amount first, so each keeps its row', async () => {
  const { db } = makeTestDb();
  const small = { name: 'Lamp', qty: 1, lineTotalCents: 3000 };
  const big = { name: 'Lamp', qty: 1, lineTotalCents: 5000 };
  const a = (await insertMailReceipt(db, mail({ items: [small, big] }), now))!;
  const before = await db.select().from(receiptItems).orderBy(receiptItems.id);
  // The bigger one is listed first: greedy pairing would give it to the small row and then miss the big one.
  expect(await insertMailReceipt(db, mail({ hour: 9, items: [big, small, BULB] }), now)).toEqual({ id: a.id, created: false, updated: true });
  const after = await db.select().from(receiptItems).orderBy(receiptItems.id);
  expect(after.slice(0, 2).map((i) => [i.id, i.lineTotalCents])).toEqual(before.map((i) => [i.id, i.lineTotalCents]));
  expect(after).toHaveLength(3);
});

// The owner stamps on paths the tests above do not reach.
async function payLater() {
  const t = await setup();
  await seedTaxonomy(t.db);
  const purchase = await addPurchase(t.db, { provider: 'klarna', merchant: 'bol.com', amountCents: 5000, plan: 'pay_later_30', categoryId: null, firstDue: null });
  await t.db.update(liabilityPurchases).set({ receiptId: t.a.id }).where(eq(liabilityPurchases.id, purchase));
  return { ...t, purchase };
}
test.each([
  ['a product choice (correctItem)', async (t: Awaited<ReturnType<typeof payLater>>) => { const [i] = await t.db.select().from(receiptItems); await correctItem(t.db, i.id, 'desk lamp', (await subcategoryByName(t.db, CATEGORY_KEY.groceries, 'Onbekend'))!); }],
  ['not pay later (undoPayLater)', (t: Awaited<ReturnType<typeof payLater>>) => undoPayLater(t.db, t.a.id, now)],
  ['the pay-later entry edited (updatePurchase)', (t: Awaited<ReturnType<typeof payLater>>) => updatePurchase(t.db, t.purchase, { merchant: 'bol.com', amountCents: 4000 })],
  ['the provider removed (deleteLiability)', async (t: Awaited<ReturnType<typeof payLater>>) => deleteLiability(t.db, (await t.db.select().from(liabilityPurchases))[0].liabilityId)],
])('stamps: %s', async (_name, edit) => {
  const t = await payLater();
  expect((await t.receipt()).ownerEditedAt).toBeNull();
  await edit(t);
  expect((await t.receipt()).ownerEditedAt).not.toBeNull();
});
