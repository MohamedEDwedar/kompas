import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { alerts, categories, liabilities, liabilityPayments, liabilityPurchases, transactions } from '@/data/schema';
import { upsertAccount, insertTransactions } from '../import';
import { getSetting } from '../settings';
import { addPurchase, listLiabilities, listLiabilityPurchases, setBalance, updateLiabilitiesFromInstalments } from '../liabilities';

const now = new Date('2026-09-13T12:00:00+02:00');

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const [openstaand] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'openstaand'));
  let n = 0;
  const insertTx = async (t: { merchantKey: string; displayName: string; amountCents: number; bookingDate: string; categoryId?: number | null }) => {
    const { inserted } = await insertTransactions(db, [{ accountId, bookingDate: t.bookingDate, amountCents: t.amountCents, currency: 'EUR', descriptionRaw: t.displayName, merchantKey: t.merchantKey, displayName: t.displayName, categoryId: t.categoryId === undefined ? openstaand.id : t.categoryId, source: 'camt', dedupeHash: `h${++n}`, needsReview: 0, createdAt: 't' }]);
    return inserted[0];
  };
  return { db, insertTx };
}

test('first Klarna debit creates the liability, asks for the balance, records the payment', async () => {
  const { db, insertTx } = await setup();
  const id = await insertTx({ displayName: 'Klarna', merchantKey: 'name:KLARNA', amountCents: -10300, bookingDate: '2026-09-05' });
  expect(await updateLiabilitiesFromInstalments(db, [id], now)).toEqual({ created: 1, payments: 1 });
  const [l] = await listLiabilities(db);
  expect(l).toMatchObject({ label: 'Klarna', provider: 'klarna', currentBalanceCents: 0, instalmentCents: 10300, dueDay: null, needsBalance: true, lastPayment: { cents: 10300, date: '2026-09-05' } });
  expect(await getSetting(db, `liability.${l.id}.needsBalance`)).toBe(1);
  expect((await db.select().from(alerts)).map((a) => [a.kind, a.dedupeKey])).toEqual([['liability_needs_balance', `liability_needs_balance:${l.id}`]]);
});

test('a second instalment reduces a set balance, is idempotent and learns the due day', async () => {
  const { db, insertTx } = await setup();
  const first = await insertTx({ displayName: 'Klarna', merchantKey: 'name:KLARNA', amountCents: -10300, bookingDate: '2026-09-05' });
  await updateLiabilitiesFromInstalments(db, [first], now);
  const [l] = await listLiabilities(db);
  await setBalance(db, l.id, 41200, 10300, null);
  expect(await getSetting(db, `liability.${l.id}.needsBalance`)).toBeNull();
  const id = await insertTx({ displayName: 'Klarna', merchantKey: 'name:KLARNA', amountCents: -10300, bookingDate: '2026-10-05' });
  expect(await updateLiabilitiesFromInstalments(db, [id], now)).toEqual({ created: 0, payments: 1 });
  expect(await updateLiabilitiesFromInstalments(db, [id], now)).toEqual({ created: 0, payments: 0 });
  expect((await listLiabilities(db))[0]).toMatchObject({ currentBalanceCents: 30900, dueDay: 5, needsBalance: false });
  expect(await db.select().from(liabilityPayments)).toHaveLength(2);
});

test('the balance never goes below zero; other categories and credits are ignored; one liability per provider', async () => {
  const { db, insertTx } = await setup();
  const a = await insertTx({ displayName: 'Riverty', merchantKey: 'name:RIVERTY', amountCents: -5000, bookingDate: '2026-09-02' });
  const b = await insertTx({ displayName: 'Riverty', merchantKey: 'name:RIVERTY', amountCents: -5000, bookingDate: '2026-09-09' });
  const refund = await insertTx({ displayName: 'Klarna', merchantKey: 'name:KLARNA', amountCents: 2000, bookingDate: '2026-09-10' });
  const lidl = await insertTx({ displayName: 'Lidl', merchantKey: 'name:LIDL', amountCents: -3000, bookingDate: '2026-09-10', categoryId: null });
  expect(await updateLiabilitiesFromInstalments(db, [a, b, refund, lidl], now)).toEqual({ created: 1, payments: 2 });
  const [l] = await listLiabilities(db);
  expect([l.provider, l.currentBalanceCents]).toEqual(['riverty', 0]);
});

test('a purchase raises the balance, counts as spend now (a manual transaction) and is listed', async () => {
  const { db } = await setup();
  const [kleding] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'kleding'));
  const pid = await addPurchase(db, { provider: 'klarna', merchant: 'Zalando', amountCents: 9000, plan: 'in_3', categoryId: kleding.id, firstDue: '2026-09-13', date: '2026-09-13' });
  const [l] = await listLiabilities(db);
  expect([l.label, l.provider, l.currentBalanceCents]).toEqual(['Klarna', 'klarna', 9000]);
  const [p] = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.id, pid));
  expect(p).toMatchObject({ merchant: 'Zalando', amountCents: 9000, plan: 'in_3', instalments: 3, remainingCents: 9000, source: 'manual', categoryId: kleding.id });
  const [tx] = await db.select().from(transactions).where(eq(transactions.id, p.transactionId!));
  expect([tx.amountCents, tx.categoryId, tx.source, tx.displayName, tx.bookingDate]).toEqual([-9000, kleding.id, 'manual', 'Zalando', '2026-09-13']);
  expect(await listLiabilityPurchases(db, false)).toEqual([expect.objectContaining({ name: 'Zalando', amountCents: 9000, categoryKey: 'kleding', plan: { parts: 3, dueDay: 13 }, chip: null })]);
});

test('instalments without a known purchase show one "aankoop onbekend" row per liability', async () => {
  const { db, insertTx } = await setup();
  const id = await insertTx({ displayName: 'Klarna', merchantKey: 'name:KLARNA', amountCents: -10300, bookingDate: '2026-09-05' });
  await updateLiabilitiesFromInstalments(db, [id], now);
  expect(await listLiabilityPurchases(db, false)).toEqual([expect.objectContaining({ name: 'Klarna (aankoop onbekend)', amountCents: 10300, categoryKey: 'openstaand', chip: 'unknown' })]);
});

test('liabilities stay inactive-proof: a deactivated one is not listed', async () => {
  const { db, insertTx } = await setup();
  await updateLiabilitiesFromInstalments(db, [await insertTx({ displayName: 'Klarna', merchantKey: 'name:KLARNA', amountCents: -10300, bookingDate: '2026-09-05' })], now);
  await db.update(liabilities).set({ active: 0 });
  expect(await listLiabilities(db)).toEqual([]);
});
