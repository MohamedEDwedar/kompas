import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { ensurePurchaseForTransaction, getPurchase, insertPurchase, pendingPurchaseCents, type PurchaseInput } from '@/data/repos/purchases';
import { alerts, categories, commitments, transactions } from '@/data/schema';
import type { Extraction } from '../extract';
import { applyInvoice, applyRefund, flagStalePurchases, isIntermediary, rematchPurchases, scoreMatch } from '../match';

// Phase 6c Task 6 (phone spec §25.4 step 5): a mail purchase finds its bank row (±5 days, ±1 cent, merchant
// fuzzy or a payment intermediary), refunds and invoices follow their purchase or fixed cost.
const p = { merchant: 'bol.com', merchantKey: 'name:BOL.COM', totalCents: 10300, purchasedAt: '2026-09-11' };
const tx = (o: Partial<Parameters<typeof scoreMatch>[1]> = {}) => ({ displayName: 'bol.com', merchantKey: 'name:BOL.COM', amountCents: -10300, bookingDate: '2026-09-13', descriptionRaw: '', counterpartyName: null, ...o });
const NOW = new Date('2026-09-20T10:00:00Z');

test('exact merchant and amount within 5 days matches', () => {
  expect(scoreMatch(p, tx())).toBeGreaterThanOrEqual(0.9);
  expect(scoreMatch(p, tx({ displayName: 'Bol.com B.V.', merchantKey: 'iban:NL00RABO0123456789' }))).toBeGreaterThanOrEqual(0.9);
});

test('Mollie/Adyen counterparties match on amount+date and are flagged as intermediary', () => {
  expect(isIntermediary('Mollie Payments B.V.', 'MOLLIE 1027443188 bol.com')).toBe(true);
  expect(isIntermediary('Adyen N.V.', '')).toBe(true);
  expect(isIntermediary('Albert Heijn', 'BEA, Betaalpas AH')).toBe(false);
  expect(scoreMatch(p, tx({ displayName: 'Mollie Payments', merchantKey: 'name:MOLLIE PAYMENTS', counterpartyName: 'Mollie Payments B.V.', bookingDate: '2026-09-12', descriptionRaw: 'MOLLIE bol.com' }))).toBeGreaterThanOrEqual(0.7);
});

test('amount off by 2 cents, 6 days apart, a credit or another shop does not match', () => {
  expect(scoreMatch(p, tx({ amountCents: -10302, bookingDate: '2026-09-12' }))).toBe(0);
  expect(scoreMatch(p, tx({ bookingDate: '2026-09-17' }))).toBe(0);
  expect(scoreMatch(p, tx({ amountCents: 10300 }))).toBe(0);
  expect(scoreMatch(p, tx({ displayName: 'Coolblue', merchantKey: 'name:COOLBLUE' }))).toBe(0);
  expect(scoreMatch(p, tx({ amountCents: -10301 }))).toBeGreaterThan(0);
});

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  const [kleding] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'kleding'));
  const purchase = (o: Partial<PurchaseInput> = {}) => insertPurchase(db, {
    source: 'mail', merchant: 'bol.com', merchantKey: 'name:BOL.COM', orderId: '1027443188', purchasedAt: '2026-09-11', totalCents: 10300,
    paymentMethod: 'ideal', categoryId: kleding.id, messageRef: 'gmail_api:1:m1', rawJson: null, dedupeHash: `mail:${o.orderId ?? '1027443188'}`, items: [], ...o,
  }, NOW);
  const bank = async (o: Partial<typeof transactions.$inferInsert> = {}) => (await insertTransactions(db, [{
    accountId, bookingDate: '2026-09-12', amountCents: -10300, currency: 'EUR', counterpartyName: 'Mollie Payments B.V.', descriptionRaw: 'MOLLIE 1027443188 bol.com',
    merchantKey: 'name:MOLLIE PAYMENTS B.V.', displayName: 'Mollie Payments B.V.', source: 'enablebanking', dedupeHash: `eb:${Math.random()}`, needsReview: 0, createdAt: 't', ...o,
  }])).inserted[0];
  return { db, accountId, kleding: kleding.id, purchase, bank };
}
const txRow = async (db: Awaited<ReturnType<typeof setup>>['db'], id: number) => (await db.select().from(transactions).where(eq(transactions.id, id)))[0];
const ext = (o: Partial<Extraction>): Extraction => ({ kind: 'refund', merchant: 'bol.com', order_id: null, purchased_at: '2026-09-15', total_cents: 10300, currency: 'EUR', payment_method: 'unknown', items: [], bnpl: null, subscription: null, refund_of_order_id: '1027443188', confidence: 0.9, ...o });

test('a Mollie debit merges with the pending purchase: the placeholder goes, the bank row takes the real merchant and category', async () => {
  const { db, purchase, bank, kleding } = await setup();
  const id = await purchase();
  const placeholder = (await getPurchase(db, id))!.transactionId!;
  expect(await pendingPurchaseCents(db, '2026-09-01', '2026-09-30')).toBe(10300);
  const bankId = await bank();
  expect(await rematchPurchases(db, [bankId])).toEqual({ matched: 1, upgraded: 1 });
  const row = await txRow(db, bankId);
  expect(row).toEqual(expect.objectContaining({ displayName: 'bol.com', merchantKey: 'name:BOL.COM', categoryId: kleding, categorySource: 'rule' }));
  expect(await txRow(db, placeholder)).toBeUndefined();
  expect(await getPurchase(db, id)).toEqual(expect.objectContaining({ status: 'matched', transactionId: bankId }));
  expect(await pendingPurchaseCents(db, '2026-09-01', '2026-09-30')).toBe(0);
  expect(await db.select().from(transactions)).toHaveLength(1); // counted once, as the bank row
});

test('a debit from the shop itself matches without renaming it; one bank row never serves two purchases', async () => {
  const { db, purchase, bank } = await setup();
  const a = await purchase();
  const b = await purchase({ orderId: '2', dedupeHash: 'mail:2' });
  const bankId = await bank({ counterpartyName: 'Bol.com B.V.', displayName: 'Bol.com B.V.', merchantKey: 'iban:NL00RABO0123456789', descriptionRaw: 'bol.com 1027443188' });
  expect(await rematchPurchases(db)).toEqual({ matched: 1, upgraded: 0 });
  expect((await txRow(db, bankId)).displayName).toBe('Bol.com B.V.');
  expect([(await getPurchase(db, a))!.status, (await getPurchase(db, b))!.status].sort()).toEqual(['matched', 'pending']);
});

test('a refund on a matched purchase marks it refunded, strikes the bank row through and raises refund_received', async () => {
  const { db, accountId, purchase, bank } = await setup();
  const id = await purchase();
  const bankId = await bank();
  await rematchPurchases(db);
  await applyRefund(db, ext({}), NOW);
  expect((await getPurchase(db, id))!.status).toBe('refunded');
  expect((await txRow(db, bankId)).refundedAt).toBe('2026-09-15');
  const [a] = await db.select().from(alerts);
  expect(a.kind).toBe('refund_received');
  expect(JSON.parse(a.payloadJson)).toEqual({ merchant: 'bol.com', cents: 10300, purchasedAt: '2026-09-11', route: null });
});

test('a refund on a still-pending purchase stops it counting; the bank row that arrives later is struck through', async () => {
  const { db, accountId, purchase, bank } = await setup();
  const id = await purchase();
  await applyRefund(db, ext({}), NOW);
  expect(await pendingPurchaseCents(db, '2026-09-01', '2026-09-30')).toBe(0);
  expect(await db.select().from(transactions)).toHaveLength(0); // the placeholder is gone with it
  const bankId = await bank();
  await rematchPurchases(db);
  expect((await getPurchase(db, id))).toEqual(expect.objectContaining({ status: 'refunded', transactionId: bankId }));
  expect((await txRow(db, bankId)).refundedAt).toBe('2026-09-15');
});

test('a partial refund of a pending purchase lowers what it counts; an unknown order raises nothing', async () => {
  const { db, accountId, purchase } = await setup();
  const id = await purchase();
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  expect((await getPurchase(db, id))).toEqual(expect.objectContaining({ status: 'pending', totalCents: 8995 }));
  expect((await txRow(db, (await getPurchase(db, id))!.transactionId!)).amountCents).toBe(-8995);
  await applyRefund(db, ext({ refund_of_order_id: 'nope', merchant: 'Elders', total_cents: 500 }), NOW);
  expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['refund_received']);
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

test('a pending purchase not seen on the bank after 30 days goes to review and raises purchase_pending_stale', async () => {
  const { db, purchase } = await setup();
  const id = await purchase({ purchasedAt: '2026-08-10' });
  const placeholder = (await getPurchase(db, id))!.transactionId;
  await purchase({ orderId: '3', dedupeHash: 'mail:3', purchasedAt: '2026-09-01' });
  expect(await flagStalePurchases(db, NOW)).toBe(1);
  expect((await getPurchase(db, id))!.status).toBe('needs_review');
  const [a] = await db.select().from(alerts);
  expect(a).toEqual(expect.objectContaining({ kind: 'purchase_pending_stale', dedupeKey: `purchase_pending_stale:${id}` }));
  expect(JSON.parse(a.payloadJson)).toEqual({ merchant: 'bol.com', cents: 10300, purchaseId: id, route: `/purchases/${placeholder}` });
});

test('what points at the placeholder (a bought wish) moves to the bank row that replaces it', async () => {
  const { db, purchase, bank } = await setup();
  const { addWish, linkWishTransaction } = require('@/data/repos/wishlist') as typeof import('@/data/repos/wishlist');
  const { wishlist } = require('@/data/schema') as typeof import('@/data/schema');
  const id = await purchase();
  const wish = await addWish(db, { label: 'Sneakers', amountCents: 10300 }, NOW);
  await linkWishTransaction(db, wish, (await getPurchase(db, id))!.transactionId!, NOW);
  const bankId = await bank();
  await rematchPurchases(db);
  expect((await db.select().from(wishlist))[0].transactionId).toBe(bankId);
});

test('COR5: the purchase made so a card debit could be split does not keep a mail purchase from that debit; both point at the bank row', async () => {
  const { db, purchase, bank } = await setup();
  const bankId = await bank({ counterpartyName: 'bol.com', merchantKey: 'name:BOL.COM', displayName: 'bol.com', descriptionRaw: 'bol.com' });
  const splitPurchase = await ensurePurchaseForTransaction(db, bankId, NOW);
  const mail = await purchase();
  await rematchPurchases(db);
  expect(await getPurchase(db, mail)).toEqual(expect.objectContaining({ status: 'matched', transactionId: bankId }));
  expect((await getPurchase(db, splitPurchase))!.transactionId).toBe(bankId); // the split still hangs on its own purchase
  expect(await pendingPurchaseCents(db, '2026-09-01', '2026-09-30')).toBe(0);
});

test('K3: an invoice far from its fixed cost is asked, not applied; K4: one order in two mails is one purchase', async () => {
  const { db, purchase } = await setup();
  const [abo] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'abonnementen'));
  const [c] = await db.insert(commitments).values({ label: 'Netflix', amountCents: 1200, cadence: 'monthly', dueDay: 6, categoryId: abo.id, confirmed: 1, merchantKey: 'name:NETFLIX.COM' }).returning({ id: commitments.id });
  await applyInvoice(db, ext({ kind: 'invoice', merchant: 'Netflix', total_cents: 99900, refund_of_order_id: null }), 'Netflix', NOW);
  expect((await db.select().from(commitments).where(eq(commitments.id, c.id)))[0].amountCents).toBe(1200);
  expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['invoice_match_question']);
  const a = await purchase({ dedupeHash: 'mail:one', purchasedAt: '2026-09-11' });
  const b = await purchase({ dedupeHash: 'mail:two', purchasedAt: '2026-09-12' });
  expect(b).toBe(a);
});

test('K5: a refund read twice lowers the purchase and the Klarna balance once', async () => {
  const { db, purchase } = await setup();
  const id = await purchase({ totalCents: 10300 });
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  expect((await getPurchase(db, id))!.totalCents).toBe(8995);
});

test('K5: a failure after the refund alert leaves neither the alert nor the money change; the re-run applies it once', async () => {
  const { db, purchase } = await setup();
  const id = await purchase({ totalCents: 10300 });
  const real = db.update.bind(db);
  let n = 0;
  const spy = jest.spyOn(db, 'update').mockImplementation(((t: never) => { if (++n === 2) throw new Error('boom'); return real(t); }) as never);
  await expect(applyRefund(db, ext({ total_cents: 1305 }), NOW)).rejects.toThrow('boom');
  spy.mockRestore();
  expect((await getPurchase(db, id))!.totalCents).toBe(10300);
  expect(await db.select().from(alerts)).toHaveLength(0);
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  await applyRefund(db, ext({ total_cents: 1305 }), NOW);
  expect((await getPurchase(db, id))!.totalCents).toBe(8995);
  expect(await db.select().from(alerts)).toHaveLength(1);
});
