import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { liabilities, liabilityPurchases, receipts, transactions } from '@/data/schema';
import { upsertAccount } from '@/data/repos/import';
import { insertMailReceipt } from '@/data/repos/receipts';
import type { Extraction } from '@/integrations/mail/extract';
import { applyMailPurchase, refundPayLater, undoPayLater } from '../bnplCommon';

const now = new Date('2026-09-13T12:00:00+02:00');
const klarna = { id: 'klarna', displayName: 'Klarna' };
const mail = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 1, ...o });

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const r = (await insertMailReceipt(db, { merchant: 'bol.com', orderId: '1027', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'klarna', messageRef: 'm', rawJson: '{}', items: [] }, now))!;
  return { db, receiptId: r.id };
}

test('a pay-later order books its spend, owes the instalments, and is idempotent', async () => {
  const { db, receiptId } = await setup();
  await applyMailPurchase(db, klarna, receiptId, mail({ bnpl: { plan: 'pay_in_3', instalments: [] } }), now);
  await applyMailPurchase(db, klarna, receiptId, mail({ bnpl: { plan: 'pay_in_3', instalments: [] } }), now); // a re-read mail
  const [lp] = await db.select().from(liabilityPurchases);
  expect(await db.select().from(liabilityPurchases)).toHaveLength(1);
  expect(lp).toMatchObject({ receiptId, amountCents: 10300, plan: 'in_3', source: 'mail' });
  expect(JSON.parse(lp.scheduleJson!).map((i: { due: string }) => i.due)).toEqual(['2026-09-11', '2026-10-11', '2026-11-10']);
  const [r] = await db.select().from(receipts);
  const [t] = await db.select().from(transactions).where(eq(transactions.id, r.transactionId!));
  expect(t).toMatchObject({ amountCents: -10300, source: 'manual', dedupeHash: `receipt:${receiptId}`, receiptId, bookingDate: '2026-09-11' });
  expect(t.categoryId).not.toBeNull(); // never the "pending purchase" look: no category and no commitment
  expect(r.paymentMethod).toBe('klarna');
  expect(lp.transactionId).toBe(t.id);
  expect(await db.select().from(liabilities)).toHaveLength(1);
});

test('a partial refund lowers the order, a full one removes it', async () => {
  const { db, receiptId } = await setup();
  await applyMailPurchase(db, klarna, receiptId, mail(), now);
  await refundPayLater(db, receiptId, 3000, now);
  expect((await db.select().from(liabilityPurchases))[0]).toMatchObject({ amountCents: 7300, remainingCents: 7300 });
  await refundPayLater(db, receiptId, 9000, now); // more than is left: capped
  expect(await db.select().from(liabilityPurchases)).toHaveLength(0);
});

test('"Remove from Outstanding" takes the debt and the spend row away; the receipt stays and waits for its debit', async () => {
  const { db, receiptId } = await setup();
  await applyMailPurchase(db, klarna, receiptId, mail(), now);
  await undoPayLater(db, receiptId, now);
  expect(await db.select().from(liabilityPurchases)).toHaveLength(0);
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await db.select().from(receipts))[0]).toMatchObject({ transactionId: null, paymentMethod: 'unknown' });
});
