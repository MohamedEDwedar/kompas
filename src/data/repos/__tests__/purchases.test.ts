import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { purchaseItems, transactions } from '@/data/schema';
import { upsertAccount } from '../import';
import { loadCycleInputs } from '../engineInputs';
import { dismissPurchase, getPurchase, getPurchaseByTransaction, insertPurchase, listPendingPurchases, pendingPurchaseCents, setPurchaseStatus, settlePurchaseOffBank } from '../purchases';

// Phase 6c Task 1 (phone spec §25.5, §11.2): a purchase from an e-mail is pending until its bank debit arrives.
const NOW = new Date('2026-09-11T10:00:00+02:00');
const cycle = { start: '2026-08-24', end: '2026-09-23', days: 31, left: 12 } as Parameters<typeof loadCycleInputs>[1];
const bol = { source: 'mail' as const, merchant: 'bol.com', merchantKey: 'bol.com', orderId: '1027443188', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'klarna', categoryId: null, messageRef: 'gmail:1:18f0aa', rawJson: null, dedupeHash: 'mail:bol.com:1027443188', items: [{ name: 'Sneakers maat 43', qty: 1, lineTotalCents: 8995 }, { name: 'Sokken 3-pack', qty: 1, lineTotalCents: 1305 }] };

test('a mail purchase is stored with its items and shows as a pending row on the timeline', async () => {
  const { db } = makeTestDb();
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const id = await insertPurchase(db, bol, NOW);
  const p = await getPurchase(db, id);
  expect(p).toMatchObject({ merchant: 'bol.com', totalCents: 10300, status: 'pending', paymentMethod: 'klarna', items: [{ name: 'Sneakers maat 43', lineTotalCents: 8995 }, { name: 'Sokken 3-pack', lineTotalCents: 1305 }] });
  const [row] = await db.select().from(transactions).where(eq(transactions.id, p!.transactionId!));
  expect(row).toMatchObject({ amountCents: -10300, source: 'manual', categoryId: null, displayName: 'bol.com', externalRef: 'mail:gmail:1:18f0aa' });
  expect((await getPurchase(db, 'mail:bol.com:1027443188'))?.id).toBe(id);
});

test('the same order twice is one purchase; pending purchases count as spent this cycle until matched', async () => {
  const { db } = makeTestDb();
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const id = await insertPurchase(db, bol, NOW);
  expect(await insertPurchase(db, bol, NOW)).toBe(id);
  expect(await db.select().from(purchaseItems)).toHaveLength(2);
  expect((await listPendingPurchases(db)).map((p) => p.id)).toEqual([id]);
  expect(await pendingPurchaseCents(db, cycle.start, cycle.end)).toBe(10300);
  expect((await loadCycleInputs(db, cycle)).pendingPurchasesCents).toBe(10300);
  await setPurchaseStatus(db, id, 'matched', { transactionId: 99 });
  expect(await pendingPurchaseCents(db, cycle.start, cycle.end)).toBe(0);
  expect((await getPurchase(db, id))?.transactionId).toBe(99);
});

// Phase 6c Task 6: the pending row's two actions (4b-extra-screens.html s-tx-detail-pending).
test('"paid with gift card or cash" keeps the purchase counted as spent, now in its category; "dismiss" drops it', async () => {
  const { db } = makeTestDb();
  const { seedTaxonomyAndRules } = require('@/data/seed') as typeof import('@/data/seed');
  await seedTaxonomyAndRules(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const a = await insertPurchase(db, bol, NOW);
  const b = await insertPurchase(db, { ...bol, orderId: '2', dedupeHash: 'mail:2', merchant: 'Coolblue', merchantKey: 'name:COOLBLUE' }, NOW);
  const txA = (await getPurchase(db, a))!.transactionId!;
  const txB = (await getPurchase(db, b))!.transactionId!;
  expect((await getPurchaseByTransaction(db, txA))?.id).toBe(a);
  await settlePurchaseOffBank(db, a);
  expect(await getPurchase(db, a)).toMatchObject({ status: 'matched', transactionId: txA });
  const [row] = await db.select().from(transactions).where(eq(transactions.id, txA));
  expect(row.categoryId).not.toBeNull(); // no longer "pending": counted as a variable expense instead
  await dismissPurchase(db, b);
  expect(await getPurchase(db, b)).toMatchObject({ status: 'dismissed', transactionId: null });
  expect(await db.select().from(transactions).where(eq(transactions.id, txB))).toHaveLength(0);
  expect(await pendingPurchaseCents(db, cycle.start, cycle.end)).toBe(0);
  expect((await loadCycleInputs(db, cycle)).variableSpentCents).toBe(10300);
});
