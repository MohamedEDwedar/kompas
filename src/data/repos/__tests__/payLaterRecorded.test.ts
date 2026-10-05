import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, categories, liabilities, liabilityPayments, merchantRules, transactions } from '@/data/schema';
import { getSetting } from '../settings';
import { insertTransactions, upsertAccount } from '../import';
import { changeCategory } from '../rules';
import { listLiabilities, updateLiabilitiesFromInstalments } from '../liabilities';
import { repairOutstanding } from '@/services/sync/steps/repairOutstanding';

const now = new Date('2026-09-13T12:00:00+02:00');
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const cat = async (key: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  const debit = async (categoryId: number | null) => (await insertTransactions(db, [{ accountId, bookingDate: '2026-09-05', amountCents: -10300, currency: 'EUR', descriptionRaw: 'Klarna', merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId, categorySource: categoryId ? 'llm' : null, source: 'camt', dedupeHash: 'k1', createdAt: 'now' }])).inserted[0];
  return { db, cat, debit };
}

test('a pay-later guess below the act band is recorded anyway: a liability and a payment, no question', async () => {
  const { db, cat, debit } = await setup();
  const openstaand = await cat('openstaand');
  await db.insert(merchantRules).values({ merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId: openstaand, confidence: 0.6, source: 'llm', createdAt: 'now', updatedAt: 'now' });
  const tx = await debit(openstaand);
  expect(await updateLiabilitiesFromInstalments(db, [tx], now)).toEqual({ created: 1, payments: 1 });
  expect(await db.select().from(liabilityPayments)).toHaveLength(1);
  expect(await db.select().from(alerts)).toEqual([]);
});

test('recategorising the debit away removes the payment, the empty provider, and remembers the answer', async () => {
  const { db, cat, debit } = await setup();
  const openstaand = await cat('openstaand');
  const tx = await debit(openstaand);
  await updateLiabilitiesFromInstalments(db, [tx], now);
  expect(await listLiabilities(db, now)).toHaveLength(1);
  await changeCategory(db, { txId: tx, categoryId: await cat('overig'), applyToEarlier: true });
  expect(await db.select().from(liabilityPayments)).toEqual([]);
  expect(await listLiabilities(db, now)).toEqual([]);
  expect(await getSetting(db, 'paylater.answer:name:KLARNA')).toBe('no');
  expect((await db.select().from(transactions).where(eq(transactions.id, tx)))[0].categoryId).toBe(await cat('overig'));
});

test('a provider that still has a typed balance or a purchase survives the removal of one payment', async () => {
  const { db, cat, debit } = await setup();
  const openstaand = await cat('openstaand');
  const tx = await debit(openstaand);
  await updateLiabilitiesFromInstalments(db, [tx], now);
  await db.update(liabilities).set({ balanceSource: 'owner', currentBalanceCents: 20000 });
  await changeCategory(db, { txId: tx, categoryId: await cat('overig'), applyToEarlier: false });
  expect(await listLiabilities(db, now)).toHaveLength(1);
});

test('the repair applies a pay-later question that was open as a Yes, once, and recomputes every liability', async () => {
  const { db, cat, debit } = await setup();
  await debit(null);
  await db.insert(alerts).values({ kind: 'paylater_question', dedupeKey: 'paylater_question:name:KLARNA', payloadJson: JSON.stringify({ merchantKey: 'name:KLARNA', payee: 'Klarna Bank AB', label: 'Klarna', route: null }), severity: 'info', createdAt: now.toISOString() });
  expect(await repairOutstanding(db, now)).toMatchObject({ answered: 1 });
  expect((await listLiabilities(db, now))[0]).toMatchObject({ provider: 'klarna', balanceSource: 'unknown' });
  expect((await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:KLARNA')))[0]).toMatchObject({ categoryId: await cat('openstaand'), source: 'manual' });
  expect((await db.select().from(alerts))[0].acknowledgedAt).not.toBeNull();
  expect(await repairOutstanding(db, now)).toEqual({ answered: 0, recomputed: 0 });
});
