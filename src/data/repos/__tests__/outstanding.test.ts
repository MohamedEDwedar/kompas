import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, categories, liabilities, liabilityPayments, liabilityPurchases, transactions } from '@/data/schema';
import { getSetting } from '../settings';
import { insertTransactions, upsertAccount } from '../import';
import { addLiability, addLiabilityPurchase, addPurchase, clearBalance, deleteLiability, deletePurchase, dismissedLiabilityKey, listLiabilities, loadInstalmentFacts, setBalance, updatePurchase, updateLiabilitiesFromInstalments, liabilityForProvider } from '../liabilities';
import { afterLiabilityChange } from '../liabilityLedger';

const now = new Date('2026-09-13T12:00:00+02:00');
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const [openstaand] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'openstaand'));
  let n = 0;
  const debit = async (o: { key: string; name: string; cents: number; day: string }) => (await insertTransactions(db, [{ accountId, bookingDate: o.day, amountCents: o.cents, currency: 'EUR', descriptionRaw: o.name, merchantKey: o.key, displayName: o.name, categoryId: openstaand.id, categorySource: 'manual', source: 'camt', dedupeHash: `h${++n}`, createdAt: 'now' }])).inserted[0];
  const liab = async () => (await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 0, currentBalanceCents: 0, updatedAt: now.toISOString(), balanceSource: 'unknown' }).returning({ id: liabilities.id }))[0].id;
  return { db, debit, liab };
}
const buy = (db: Awaited<ReturnType<typeof setup>>['db'], liabilityId: number, merchant: string, amountCents: number, createdAt: string) =>
  addLiabilityPurchase(db, { liabilityId, merchant, amountCents, plan: 'pay_later_30', schedule: [], source: 'manual', categoryId: null, transactionId: null, purchasedAt: createdAt.slice(0, 10) }, new Date(createdAt));

test('purchases and payments give the balance; the oldest purchase is paid first; never below zero', async () => {
  const { db, liab } = await setup();
  const id = await liab();
  await buy(db, id, 'bol.com', 10000, '2026-08-01T10:00:00Z');
  await buy(db, id, 'Zalando', 5000, '2026-09-05T10:00:00Z');
  expect((await listLiabilities(db, now))[0]).toMatchObject({ currentBalanceCents: 15000, balanceSource: 'derived' });
  await db.insert(liabilityPayments).values({ liabilityId: id, transactionId: (await db.insert(transactions).values({ accountId: 1, bookingDate: '2026-09-10', amountCents: -12000, descriptionRaw: 'k', merchantKey: 'name:KLARNA', source: 'camt', dedupeHash: 'x1', createdAt: 'now' }).returning({ id: transactions.id }))[0].id, amountCents: 12000, date: '2026-09-10' });
  await afterLiabilityChange(db, id, now);
  expect((await db.select().from(liabilityPurchases).orderBy(liabilityPurchases.id)).map((p) => p.remainingCents)).toEqual([0, 3000]);
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(3000);
  await db.update(liabilityPayments).set({ amountCents: 99999 });
  await afterLiabilityChange(db, id, now);
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(0);
});

test('a liability the bank saw first has an unknown balance — no question, no alert, no flag', async () => {
  const { db, debit } = await setup();
  const tx = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-09-05' });
  expect(await updateLiabilitiesFromInstalments(db, [tx], now)).toEqual({ created: 1, payments: 1 });
  expect((await listLiabilities(db, now))[0]).toMatchObject({ label: 'Klarna', balanceSource: 'unknown', currentBalanceCents: 0, instalmentCents: 10300 });
  expect(await db.select().from(alerts)).toEqual([]);
  expect(await getSetting(db, 'liability.1.needsBalance')).toBeNull();
});

test('a balance the owner typed wins until it is cleared; later payments still lower it', async () => {
  const { db, debit } = await setup();
  const first = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-09-05' });
  await updateLiabilitiesFromInstalments(db, [first], now);
  const [l] = await listLiabilities(db, now);
  await setBalance(db, l.id, 41200, 10300, null);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'owner', currentBalanceCents: 41200 });
  await buy(db, l.id, 'bol.com', 5000, '2026-09-06T10:00:00Z');
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(41200); // a purchase does not overwrite what the owner said
  const second = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-10-05' });
  await updateLiabilitiesFromInstalments(db, [second], now);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'owner', currentBalanceCents: 30900, dueDay: 5 });
  await clearBalance(db, l.id);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'derived', currentBalanceCents: 0 }); // 5000 bought, 20600 paid: nothing left
  await setBalance(db, l.id, null, 9900, 12); // only the instalment and the day: still derived
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'derived', instalmentCents: 9900, dueDay: 12 });
});

test('adding a provider by hand: with or without a balance; the same provider again is the same one', async () => {
  const { db } = await setup();
  const a = await addLiability(db, { label: 'Riverty', balanceCents: null, instalmentCents: null, dueDay: null });
  expect((await listLiabilities(db, now))[0]).toMatchObject({ label: 'Riverty', provider: 'riverty', balanceSource: 'unknown' });
  expect(await addLiability(db, { label: 'Riverty', balanceCents: 25000, instalmentCents: 5000, dueDay: 8 })).toBe(a);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'owner', currentBalanceCents: 25000, instalmentCents: 5000, dueDay: 8 });
});

test('deleting a provider is remembered: the detector does not bring it back; adding it by hand later works', async () => {
  const { db, debit } = await setup();
  const first = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-09-05' });
  await updateLiabilitiesFromInstalments(db, [first], now);
  const [l] = await listLiabilities(db, now);
  await buy(db, l.id, 'bol.com', 5000, '2026-09-06T10:00:00Z');
  await deleteLiability(db, l.id);
  expect(await listLiabilities(db, now)).toEqual([]);
  expect(await db.select().from(liabilityPurchases)).toEqual([]);
  expect(await db.select().from(liabilityPayments)).toEqual([]);
  expect(await getSetting(db, dismissedLiabilityKey('klarna'))).toBe(true);
  const second = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-10-05' });
  expect(await updateLiabilitiesFromInstalments(db, [second], now)).toEqual({ created: 0, payments: 0 });
  expect(await liabilityForProvider(db, 'klarna', 'Klarna', now)).toBeNull();
  await addLiability(db, { label: 'Klarna', balanceCents: null, instalmentCents: null, dueDay: null });
  expect(await listLiabilities(db, now)).toHaveLength(1);
  expect(await getSetting(db, dismissedLiabilityKey('klarna'))).toBeNull();
});

test('deleting a hand-added purchase takes its spend row with it and the balance follows', async () => {
  const { db } = await setup();
  const id = await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: null, firstDue: '2026-09-13' });
  expect(await db.select().from(transactions)).toHaveLength(1);
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(20000);
  await deletePurchase(db, id);
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ currentBalanceCents: 0, balanceSource: 'unknown' });
});

test('the engine facts: the schedule from the purchases, the learned instalment, whether the balance is known', async () => {
  const { db } = await setup();
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: null, firstDue: '2026-09-13' });
  const [f] = await loadInstalmentFacts(db);
  expect(f).toMatchObject({ label: 'Klarna', balanceKnown: true, balanceCents: 20000, instalmentCents: null });
  expect(f.schedule.map((s) => [s.merchant, s.due, s.amountCents])).toEqual([['Coolblue', '2026-09-13', 6667], ['Coolblue', '2026-10-13', 6667], ['Coolblue', '2026-11-12', 6666]]);
});

test('editing a hand-added purchase: shop, amount, plan and category follow into its spend row and the balance', async () => {
  const { db } = await setup();
  const id = await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: null, firstDue: '2026-09-13' });
  const [kleding] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'kleding'));
  await updatePurchase(db, id, { merchant: ' Coolblue.nl ', amountCents: 15000, plan: 'pay_later_30', categoryKey: 'kleding' });
  const [p] = await db.select().from(liabilityPurchases);
  expect(p).toMatchObject({ merchant: 'Coolblue.nl', amountCents: 15000, plan: 'pay_later_30', instalments: 1, categoryId: kleding.id, remainingCents: 15000 });
  expect((await db.select().from(transactions))[0]).toMatchObject({ amountCents: -15000, displayName: 'Coolblue.nl', categoryId: kleding.id });
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(15000);
  const [f] = await loadInstalmentFacts(db);
  expect(f.schedule).toEqual([{ merchant: 'Coolblue.nl', due: '2026-09-13', amountCents: 15000 }]);
});
