import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { budgets, categories, transactions } from '@/data/schema';
import { insertTransactions, upsertAccount } from '../import';
import { addCashLog } from '../cashLog';
import { loadCycleInputs } from '../engineInputs';
import { listBudgetsWithSpend } from '../budgets';

// Phase 6b Task 6 (§15.14, build spec §21.14): cash counts as variable spend in its category; once the cycle has
// cash logs, the ATM withdrawals that funded them leave variable spend (else they would count twice).
const cycle = { start: '2026-08-24', end: '2026-09-23', days: 31, left: 11 } as Parameters<typeof loadCycleInputs>[1];
const NOW = new Date('2026-09-13T10:00:00+02:00');

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const id = async (key: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const row = (cents: number, hash: string) => ({ accountId: acc, bookingDate: '2026-09-01', amountCents: cents, currency: 'EUR', descriptionRaw: hash, merchantKey: '', source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't' });
  const { inserted } = await insertTransactions(db, [row(-7200, 'ah'), row(-5000, 'atm')]);
  await db.update(transactions).set({ categoryId: await id('boodschappen') }).where(eq(transactions.id, inserted[0]));
  await db.update(transactions).set({ categoryId: await id('contant') }).where(eq(transactions.id, inserted[1]));
  await db.insert(budgets).values({ categoryId: await id('koffie'), limitCents: 4000, createdAt: 't' } as typeof budgets.$inferInsert);
  return { db, id };
}

test('without cash logs the ATM withdrawal stays variable spend', async () => {
  const { db } = await setup();
  const i = await loadCycleInputs(db, cycle);
  expect([i.variableSpentCents, i.cashCents]).toEqual([12200, 0]);
});

test('a cash log counts in its category and the withdrawal leaves variable spend', async () => {
  const { db, id } = await setup();
  await addCashLog(db, { amountCents: 350, categoryId: await id('koffie'), note: 'koffie station' }, NOW);
  const i = await loadCycleInputs(db, cycle);
  expect([i.variableSpentCents, i.cashCents]).toEqual([7200, 350]);
  expect((await listBudgetsWithSpend(db, cycle.start, cycle.end)).find((b) => b.key === 'koffie')?.spentCents).toBe(350);
});
