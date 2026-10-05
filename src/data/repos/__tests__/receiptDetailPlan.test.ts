import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount } from '../import';
import { insertMailReceipt, getReceipt } from '../receipts';
import { applyMailPurchase } from '@/integrations/liabilities/bnplCommon';

const now = new Date('2026-09-13T12:00:00+02:00');
test('a mail receipt reports its order number, and its pay-later plan when it has one', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const id = (await insertMailReceipt(db, { merchant: 'bol.com', orderId: '1027', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'klarna', messageRef: 'm', rawJson: '{}', items: [] }, now))!.id;
  expect(await getReceipt(db, id)).toMatchObject({ orderId: '1027', payLater: null, refundedAt: null, transactionId: null });
  await applyMailPurchase(db, { id: 'klarna', displayName: 'Klarna' }, id, { kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [], bnpl: { plan: 'pay_in_3', instalments: [] }, subscription: null, refund_of_order_id: null, confidence: 1 }, now);
  expect((await getReceipt(db, id, '2026-09-12'))!.payLater).toEqual({ provider: 'klarna', amountCents: 10300, parts: 3, perPartCents: 3433, nextDue: '2026-10-11' });
});
