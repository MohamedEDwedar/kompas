import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { pendingPurchaseCents } from '@/data/repos/purchases';
import { deleteReceipt, insertMailReceipt } from '@/data/repos/receipts';
import { listLiabilities, listLiabilityPurchases, updateLiabilitiesFromInstalments } from '@/data/repos/liabilities';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { upsertSender } from '@/data/repos/mail';
import { categories, liabilityPurchases, merchantRules, receipts, transactions } from '@/data/schema';
import { storeKeyForName } from '@/normalise/merchant';
import type { Extraction } from '@/integrations/mail/extract';
import { instalmentSchedule } from '../bnplCommon';
import { liabilitySources } from '../registry';

// Phase 6c Task 7 (phone spec §24.3): a BNPL purchase from an e-mail feeds its provider's liability; the bank's
// instalments lower it (Phase 4); the spend counts once, when bought.
const NOW = new Date('2026-09-20T10:00:00Z');
const cycle = { start: '2026-08-24', end: '2026-09-23', days: 31, left: 3 } as Parameters<typeof loadCycleInputs>[1];

test('pay in 3 splits 103,00 into 34,34 + 34,33 + 34,33 at 0/30/60 days', () => {
  expect(instalmentSchedule(10300, 'pay_in_3', '2026-09-05')).toEqual([{ due: '2026-09-05', amountCents: 3434 }, { due: '2026-10-05', amountCents: 3433 }, { due: '2026-11-04', amountCents: 3433 }]);
});
test('pay later 30 is one instalment', () => {
  expect(instalmentSchedule(30900, 'pay_later_30', '2026-08-29')).toEqual([{ due: '2026-09-28', amountCents: 30900 }]);
});
test('the registry knows Klarna, Riverty and in3 by payment method; others have no liability source', () => {
  expect(liabilitySources.forPaymentMethod('klarna')?.displayName).toBe('Klarna');
  expect(liabilitySources.forPaymentMethod('riverty')?.id).toBe('riverty');
  expect(liabilitySources.forPaymentMethod('in3')?.id).toBe('in3');
  expect(liabilitySources.forPaymentMethod('ideal')).toBeUndefined();
});

const zalando = (o: Partial<Extraction> = {}): Extraction => ({
  kind: 'purchase', merchant: 'Zalando', order_id: 'Z1', purchased_at: '2026-09-05', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [],
  bnpl: { plan: 'pay_in_3', instalments: [{ due: '2026-09-05', amountCents: 3434 }, { due: '2026-10-05', amountCents: 3433 }, { due: '2026-11-04', amountCents: 3433 }].map((i) => ({ due: i.due, amount_cents: i.amountCents })) },
  subscription: null, refund_of_order_id: null, confidence: 0.9, ...o,
});

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  const [kleding] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'kleding'));
  const [openstaand] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'openstaand'));
  await db.insert(merchantRules).values({ merchantKey: storeKeyForName('Zalando'), displayName: 'Zalando', categoryId: kleding.id, confidence: 1, source: 'manual', createdAt: 't', updatedAt: 't' });
  const id = (await insertMailReceipt(db, { merchant: 'Zalando', orderId: 'Z1', purchasedAt: '2026-09-05', totalCents: 10300, paymentMethod: 'klarna', messageRef: 'gmail_api:1:z', rawJson: '{}', items: [] }, NOW))!.id;
  return { db, accountId, id, openstaand: openstaand.id };
}

test('a Klarna mail purchase raises the balance with its schedule, counts once (through its instalments), and the bank instalment lowers it', async () => {
  const { db, accountId, id, openstaand } = await setup();
  const klarna = liabilitySources.forPaymentMethod('klarna')!;
  await klarna.onMailPurchase(db, id, zalando(), NOW);
  await klarna.onMailPurchase(db, id, zalando(), NOW); // a second mail about the same order changes nothing
  let [l] = await listLiabilities(db, NOW);
  expect(l).toMatchObject({ provider: 'klarna', label: 'Klarna', currentBalanceCents: 10300, balanceSource: 'derived', nextDue: { date: '2026-10-05', cents: 3433 }, paths: { bank: false, mail: true } });
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0]).toMatchObject({ paymentMethod: 'klarna', transactionId: expect.any(Number) });
  expect(await pendingPurchaseCents(db, cycle.start, cycle.end)).toBe(0);
  // Counted once, through its instalments: the spend row of a pay-later purchase is not also variable spend (decision 7.3).
  const inputs = await loadCycleInputs(db, cycle);
  expect(inputs.variableSpentCents).toBe(0);
  expect(inputs.instalments).toEqual([{ label: 'Klarna · Zalando', date: '2026-09-05', amountCents: 3434 }]);

  const { inserted } = await insertTransactions(db, [{ accountId, bookingDate: '2026-09-05', amountCents: -3434, currency: 'EUR', counterpartyName: 'Klarna', descriptionRaw: 'Klarna', merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId: openstaand, categorySource: 'rule', source: 'enablebanking', dedupeHash: 'eb:k1', needsReview: 0, createdAt: 't' }]);
  await updateLiabilitiesFromInstalments(db, inserted, NOW);
  [l] = await listLiabilities(db, NOW);
  expect(l).toMatchObject({ currentBalanceCents: 6866, lastPayment: { cents: 3434, date: '2026-09-05' }, paths: { bank: true, mail: true } });
  expect((await loadCycleInputs(db, cycle)).variableSpentCents).toBe(0); // the repayment is not spend either

  const [row] = await listLiabilityPurchases(db, false);
  expect(row).toMatchObject({ name: 'Zalando', categoryKey: 'kleding', amountCents: 10300, chip: 'e-mail', plan: { parts: 3, dueDay: 5 } });
});

test('an active Klarna sender alone marks the mail path; pay later without a table gets its 30-day instalment', async () => {
  const { db, id } = await setup();
  await upsertSender(db, { addressPattern: '*@klarna.com', displayName: 'Klarna', kindHint: 'bnpl', status: 'active', seeded: 1 }, 't');
  await liabilitySources.forPaymentMethod('klarna')!.onMailPurchase(db, id, zalando({ bnpl: null }), NOW);
  const [l] = await listLiabilities(db, NOW);
  expect(l.nextDue).toEqual({ date: '2026-10-05', cents: 10300 });
  expect(l.paths.mail).toBe(true);
});

test('a refund of a Klarna purchase lowers the Klarna balance and never looks for a bank row', async () => {
  const { db, accountId, id } = await setup();
  const { applyRefund } = require('@/integrations/mail/match') as typeof import('@/integrations/mail/match');
  const { rematchReceipts } = require('@/services/sync/steps/rematchReceipts') as typeof import('@/services/sync/steps/rematchReceipts');
  await liabilitySources.forPaymentMethod('klarna')!.onMailPurchase(db, id, zalando(), NOW);
  await applyRefund(db, { ...zalando(), kind: 'refund', order_id: null, refund_of_order_id: 'Z1', purchased_at: '2026-09-15', bnpl: null }, NOW);
  // What is owed follows the liability's purchases (afterLiabilityChange): the refunded order is gone from them and from the balance.
  expect(await db.select().from(liabilityPurchases)).toEqual([]);
  expect((await listLiabilities(db, NOW))[0]).toMatchObject({ currentBalanceCents: 0, balanceSource: 'unknown' });
  expect((await loadCycleInputs(db, cycle)).variableSpentCents).toBe(0);
  await insertTransactions(db, [{ accountId, bookingDate: '2026-09-06', amountCents: -10300, currency: 'EUR', counterpartyName: 'Zalando', descriptionRaw: 'Zalando', merchantKey: 'name:ZALANDO', displayName: 'Zalando', source: 'enablebanking', dedupeHash: 'eb:z', needsReview: 0, createdAt: 't' }]);
  expect((await rematchReceipts(db, NOW)).linked).toBe(0); // the refunded order is not offered to the matcher
});

// afterLiabilityChange runs inside the refund's atomic(): it must not open its own (atomic serialises on one queue, a nested call never returns).
test('a refund of one of two pay-later orders completes and lowers the balance once, even when the refund mail is read twice', async () => {
  const { db, id } = await setup();
  const { applyRefund } = require('@/integrations/mail/match') as typeof import('@/integrations/mail/match');
  const klarna = liabilitySources.forPaymentMethod('klarna')!;
  const id2 = (await insertMailReceipt(db, { merchant: 'Zalando', orderId: 'Z2', purchasedAt: '2026-09-06', totalCents: 5000, paymentMethod: 'klarna', messageRef: 'gmail_api:2:z', rawJson: '{}', items: [] }, NOW))!.id;
  await klarna.onMailPurchase(db, id, zalando(), NOW);
  await klarna.onMailPurchase(db, id2, zalando({ order_id: 'Z2', total_cents: 5000, purchased_at: '2026-09-06', bnpl: null }), NOW);
  expect((await listLiabilities(db, NOW))[0]).toMatchObject({ currentBalanceCents: 15300 });
  const refund = { ...zalando(), kind: 'refund' as const, order_id: null, refund_of_order_id: 'Z1', purchased_at: '2026-09-15', bnpl: null };
  await applyRefund(db, refund, NOW);
  await applyRefund(db, refund, NOW);
  expect((await listLiabilities(db, NOW))[0]).toMatchObject({ currentBalanceCents: 5000, balanceSource: 'derived' });
  expect(await db.select().from(liabilityPurchases)).toHaveLength(1);
});

// Ruling (C1 close): deleting a pay-later receipt takes its spend row and its debt with it; the tombstone stays.
test('deleting a pay-later receipt removes its spend row and liability purchase, lowers the balance, and keeps the tombstone', async () => {
  const { db, id } = await setup();
  const klarna = liabilitySources.forPaymentMethod('klarna')!;
  const id2 = (await insertMailReceipt(db, { merchant: 'Zalando', orderId: 'Z2', purchasedAt: '2026-09-06', totalCents: 5000, paymentMethod: 'klarna', messageRef: 'gmail_api:2:z', rawJson: '{}', items: [] }, NOW))!.id;
  await klarna.onMailPurchase(db, id, zalando(), NOW);
  await klarna.onMailPurchase(db, id2, zalando({ order_id: 'Z2', total_cents: 5000, purchased_at: '2026-09-06', bnpl: null }), NOW);
  await deleteReceipt(db, id);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))).toEqual([]);
  expect((await db.select().from(transactions)).map((t) => t.dedupeHash)).toEqual([`receipt:${id2}`]);
  expect((await db.select().from(liabilityPurchases)).map((p) => p.receiptId)).toEqual([id2]);
  expect((await listLiabilities(db, NOW))[0]).toMatchObject({ currentBalanceCents: 5000, balanceSource: 'derived' });
  expect(await insertMailReceipt(db, { merchant: 'Zalando', orderId: 'Z1', purchasedAt: '2026-09-05', totalCents: 10300, paymentMethod: 'klarna', messageRef: 'gmail_api:1:z', rawJson: '{}', items: [] }, NOW)).toBeNull();
});
