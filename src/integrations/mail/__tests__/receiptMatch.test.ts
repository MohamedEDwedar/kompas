import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts, liabilities, liabilityPurchases, receipts, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertMailReceipt } from '@/data/repos/receipts';
import { applyMailPurchase } from '@/integrations/liabilities/bnplCommon';
import { storeKeyForName } from '@/normalise/merchant';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import type { Extraction } from '../extract';
import { applyRefund } from '../match';

const now = new Date('2026-09-13T12:00:00+02:00');
const BOL = storeKeyForName('bol.com');
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const debit = async (o: { name: string; key: string; cents: number; day: string; desc?: string; counterparty?: string }) =>
    (await insertTransactions(db, [{ accountId, bookingDate: o.day, amountCents: o.cents, currency: 'EUR', descriptionRaw: o.desc ?? o.name, merchantKey: o.key, displayName: o.name, counterpartyName: o.counterparty ?? null, source: 'camt', dedupeHash: `h${++n}`, createdAt: 't' }])).inserted[0];
  const order = async (o: { merchant?: string; orderId?: string | null; cents?: number; day?: string } = {}) =>
    (await insertMailReceipt(db, { merchant: o.merchant ?? 'bol.com', orderId: o.orderId === undefined ? '1027' : o.orderId, purchasedAt: o.day ?? '2026-09-11', totalCents: o.cents ?? 6150, paymentMethod: 'ideal', messageRef: 'm', rawJson: '{}', items: [] }, now))!.id;
  return { db, debit, order };
}
const refundMail = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'refund', merchant: 'bol.com', order_id: null, purchased_at: '2026-09-14', total_cents: 6150, currency: 'EUR', payment_method: 'unknown', items: [], bnpl: null, subscription: null, refund_of_order_id: '1027', confidence: 1, ...o });

test('the order mail first, its debit later: the next rematch links them both ways', async () => {
  const { db, debit, order } = await setup();
  const id = await order();
  expect((await rematchReceipts(db, now)).linked).toBe(0);
  const tx = await debit({ name: 'bol.com', key: BOL, cents: -6150, day: '2026-09-12' });
  expect((await rematchReceipts(db, now)).linked).toBe(1);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0]).toMatchObject({ transactionId: tx, matchConfidence: 1 });
  expect((await db.select().from(transactions).where(eq(transactions.id, tx)))[0].receiptId).toBe(id);
});

test('the debit first, the order mail later: the same link', async () => {
  const { db, debit, order } = await setup();
  const tx = await debit({ name: 'bol.com', key: BOL, cents: -6150, day: '2026-09-12' });
  const id = await order();
  await rematchReceipts(db, now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).toBe(tx);
});

test('a payment intermediary that names the shop links, and its row takes the shop name', async () => {
  const { db, debit, order } = await setup();
  const id = await order({ merchant: 'Coolblue', orderId: 'C-1', cents: 22900 });
  const tx = await debit({ name: 'Adyen', key: 'name:adyen', cents: -22900, day: '2026-09-12', desc: 'Adyen NV Coolblue bestelling C-1', counterparty: 'Adyen N.V.' });
  await rematchReceipts(db, now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).toBe(tx);
  expect((await db.select().from(transactions).where(eq(transactions.id, tx)))[0]).toMatchObject({ displayName: 'Coolblue', merchantKey: storeKeyForName('Coolblue') });
});

test('two same-amount debits that do not name the shop stay unlinked (the owner links it)', async () => {
  const { db, debit, order } = await setup();
  const id = await order();
  await debit({ name: 'Foo', key: 'name:foo', cents: -6150, day: '2026-09-12' });
  await debit({ name: 'Bar', key: 'name:bar', cents: -6150, day: '2026-09-12' });
  await rematchReceipts(db, now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).toBeNull();
});

test('a debit four days away is out of the three-day window', async () => {
  const { db, debit, order } = await setup();
  const id = await order();
  await debit({ name: 'bol.com', key: BOL, cents: -6150, day: '2026-09-15' });
  await rematchReceipts(db, now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).toBeNull();
});

test('a refund by order number marks the receipt, strikes its bank row, and is applied once', async () => {
  const { db, debit, order } = await setup();
  const id = await order();
  const tx = await debit({ name: 'bol.com', key: BOL, cents: -6150, day: '2026-09-12' });
  await rematchReceipts(db, now);
  await applyRefund(db, refundMail(), now);
  await applyRefund(db, refundMail(), now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].refundedAt).toBe('2026-09-14');
  expect((await db.select().from(transactions).where(eq(transactions.id, tx)))[0].refundedAt).toBe('2026-09-14');
  expect((await db.select().from(alerts)).filter((a) => a.kind === 'refund_received')).toHaveLength(1);
});

test('a partial refund of a receipt not on the bank yet lowers what it counts', async () => {
  const { db, order } = await setup();
  const id = await order();
  await applyRefund(db, refundMail({ total_cents: 1000 }), now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0]).toMatchObject({ totalCents: 5150, refundedAt: null });
});

test('a refunded pay-later order lowers what is owed and drops its spend row', async () => {
  const { db, order } = await setup();
  await upsertAccount(db, { iban: 'NL00ABNA0000009999', provider: 'camt', currency: 'EUR' }); // idempotent: an account exists
  const id = await order();
  await applyMailPurchase(db, { id: 'klarna', displayName: 'Klarna' }, id, { ...refundMail(), kind: 'purchase', payment_method: 'klarna', refund_of_order_id: null, bnpl: null }, now);
  await applyRefund(db, refundMail(), now);
  expect(await db.select().from(liabilityPurchases)).toHaveLength(0);
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].refundedAt).toBe('2026-09-14');
  expect(await db.select().from(liabilities)).toHaveLength(1);
});
