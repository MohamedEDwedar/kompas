import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { insertMailReceipt } from '@/data/repos/receipts';
import { alerts, categories, commitments, receipts, transactions } from '@/data/schema';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import type { Extraction } from '../extract';
import { applyInvoice, applyRefund, isIntermediary } from '../match';

// An order mail is a receipt that meets its bank row in the receipt matcher (receiptMatch.test.ts); this file keeps the intermediary
// list, invoices following their fixed cost, and the refund guarantees (read twice, failure in the middle).
const NOW = new Date('2026-09-20T10:00:00Z');

test('Mollie/Adyen counterparties are flagged as intermediaries; a shop is not', () => {
  expect(isIntermediary('Mollie Payments B.V.', 'MOLLIE 1027443188 bol.com')).toBe(true);
  expect(isIntermediary('Adyen N.V.', '')).toBe(true);
  expect(isIntermediary('Albert Heijn', 'BEA, Betaalpas AH')).toBe(false);
});

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  const order = async (o: { orderId?: string; cents?: number; day?: string } = {}) =>
    (await insertMailReceipt(db, { merchant: 'bol.com', orderId: o.orderId ?? '1027443188', purchasedAt: o.day ?? '2026-09-11', totalCents: o.cents ?? 10300, paymentMethod: 'ideal', messageRef: 'gmail_api:1:m1', rawJson: '{}', items: [] }, NOW))!.id;
  const bank = async (o: Partial<typeof transactions.$inferInsert> = {}) => (await insertTransactions(db, [{
    accountId, bookingDate: '2026-09-12', amountCents: -10300, currency: 'EUR', counterpartyName: 'Mollie Payments B.V.', descriptionRaw: 'MOLLIE 1027443188 bol.com',
    merchantKey: 'name:MOLLIE PAYMENTS B.V.', displayName: 'Mollie Payments B.V.', source: 'enablebanking', dedupeHash: `eb:${Math.random()}`, needsReview: 0, createdAt: 't', ...o,
  }])).inserted[0];
  return { db, order, bank };
}
const receiptRow = async (db: Awaited<ReturnType<typeof setup>>['db'], id: number) => (await db.select().from(receipts).where(eq(receipts.id, id)))[0];
const ext = (o: Partial<Extraction>): Extraction => ({ kind: 'refund', merchant: 'bol.com', order_id: null, purchased_at: '2026-09-15', total_cents: 10300, currency: 'EUR', payment_method: 'unknown', items: [], bnpl: null, subscription: null, refund_of_order_id: '1027443188', confidence: 0.9, ...o });

test('an unknown order raises nothing', async () => {
  const { db, order } = await setup();
  await order();
  await applyRefund(db, ext({ refund_of_order_id: 'nope', merchant: 'Elders', total_cents: 500 }), NOW);
  expect(await db.select().from(alerts)).toEqual([]);
});

test('an invoice more than 2% off its fixed cost updates the amount and raises commitment_amount_changed once', async () => {
  const { db } = await setup();
  const [abo] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'abonnementen'));
  const [c] = await db.insert(commitments).values({ label: 'Netflix', amountCents: 1200, cadence: 'monthly', dueDay: 6, categoryId: abo.id, confirmed: 1, merchantKey: 'name:NETFLIX.COM' }).returning({ id: commitments.id });
  const invoice = ext({ kind: 'invoice', merchant: 'Netflix', total_cents: 1399, refund_of_order_id: null, subscription: { period_start: '2026-09-06', period_end: '2026-10-05' } });
  await applyInvoice(db, invoice, 'Netflix', NOW);
  await applyInvoice(db, invoice, 'Netflix', NOW);
  expect((await db.select().from(commitments).where(eq(commitments.id, c.id)))[0].amountCents).toBe(1399);
  const rows = await db.select().from(alerts);
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0].payloadJson)).toEqual({ label: 'Netflix', fromCents: 1200, toCents: 1399, route: '/plan/fixed' });
  await applyInvoice(db, ext({ kind: 'invoice', merchant: 'Netflix', total_cents: 1410, refund_of_order_id: null }), 'Netflix', NOW);
  expect((await db.select().from(commitments).where(eq(commitments.id, c.id)))[0].amountCents).toBe(1399); // < 2 %
});

test('COR5: the purchase made so a card debit could be split does not keep an order receipt from that debit', async () => {
  const { db, order, bank } = await setup();
  const bankId = await bank({ counterpartyName: 'bol.com', merchantKey: 'name:BOL.COM', displayName: 'bol.com', descriptionRaw: 'bol.com' });
  await ensurePurchaseForTransaction(db, bankId, NOW);
  const id = await order();
  await rematchReceipts(db, NOW);
  expect((await receiptRow(db, id)).transactionId).toBe(bankId);
});

test('K3: an invoice far from its fixed cost is asked, not applied', async () => {
  const { db } = await setup();
  const [abo] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'abonnementen'));
  const [c] = await db.insert(commitments).values({ label: 'Netflix', amountCents: 1200, cadence: 'monthly', dueDay: 6, categoryId: abo.id, confirmed: 1, merchantKey: 'name:NETFLIX.COM' }).returning({ id: commitments.id });
  await applyInvoice(db, ext({ kind: 'invoice', merchant: 'Netflix', total_cents: 99900, refund_of_order_id: null }), 'Netflix', NOW);
  expect((await db.select().from(commitments).where(eq(commitments.id, c.id)))[0].amountCents).toBe(1200);
  expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['invoice_match_question']);
});

test('K5: a refund read twice lowers the receipt once', async () => {
  const { db, order } = await setup();
  const id = await order({ cents: 10300 });
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  expect((await receiptRow(db, id)).totalCents).toBe(8995);
});

test('K5: a failure after the refund alert leaves neither the alert nor the money change; the re-run applies it once', async () => {
  const { db, order } = await setup();
  const id = await order({ cents: 10300 });
  const real = db.update.bind(db);
  let n = 0;
  const spy = jest.spyOn(db, 'update').mockImplementation(((t: never) => { if (++n === 1) throw new Error('boom'); return real(t); }) as never);
  await expect(applyRefund(db, ext({ total_cents: 1305 }), NOW)).rejects.toThrow('boom');
  spy.mockRestore();
  expect((await receiptRow(db, id)).totalCents).toBe(10300);
  expect(await db.select().from(alerts)).toHaveLength(0);
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  expect((await receiptRow(db, id)).totalCents).toBe(8995);
  expect(await db.select().from(alerts)).toHaveLength(1);
});
