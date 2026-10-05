import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { liabilityPurchases, receipts, transactions } from '@/data/schema';
import { upsertAccount } from '@/data/repos/import';
import { insertMailReceipt } from '@/data/repos/receipts';
import { listLiabilities } from '@/data/repos/liabilities';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor } from '@/engine/cycle';
import { applyRefund } from '@/integrations/mail/match';
import { applyMailPurchase } from '../bnplCommon';
import type { Extraction } from '@/integrations/mail/extract';

// Clarity C1 Review Focus 5: a refunded pay-later order lowers what is owed once, and left to spend subtracts the order once.
const now = new Date('2026-09-13T12:00:00+02:00');
const cycle = cycleFor(24, now); // 24 Aug – 23 Sep
const mail = (o: Partial<Extraction>): Extraction => ({ kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [], bnpl: { plan: 'pay_in_3', instalments: [] }, subscription: null, refund_of_order_id: null, confidence: 1, ...o });

async function order() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const id = (await insertMailReceipt(db, { merchant: 'bol.com', orderId: '1027', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'klarna', messageRef: 'm', rawJson: '{}', items: [] }, now))!.id;
  await applyMailPurchase(db, { id: 'klarna', displayName: 'Klarna' }, id, mail({}), now);
  return { db, id };
}

test('a pay-later order is subtracted from left to spend once (its first instalment), not also as spend', async () => {
  const { db } = await order();
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  expect(inputs.variableSpentCents).toBe(0);
  expect(q.instalmentsDueCents).toBe(3434);
  expect(q.safeCents).toBe(cycleQuantities({ ...inputs, instalments: [] }).safeCents - 3434);
});

test('a refunded pay-later order lowers what is owed once, drops its spend row and its instalments, and a second refund mail changes nothing', async () => {
  const { db, id } = await order();
  expect((await listLiabilities(db, now))[0]).toMatchObject({ currentBalanceCents: 10300, balanceSource: 'derived' });
  const refund = mail({ kind: 'refund', purchased_at: '2026-09-14', refund_of_order_id: '1027', order_id: null, bnpl: null });
  await applyRefund(db, refund, now);
  await applyRefund(db, refund, now);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ currentBalanceCents: 0, balanceSource: 'unknown' });
  expect(await db.select().from(liabilityPurchases)).toHaveLength(0);
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].refundedAt).toBe('2026-09-14');
  const inputs = await loadCycleInputs(db, cycle);
  expect([inputs.instalments, inputs.variableSpentCents]).toEqual([[], 0]);
});
