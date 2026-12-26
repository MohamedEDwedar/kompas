import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, categories, commitments, goals } from '@/data/schema';
import { getSetting, setSetting } from '../settings';
import { saveCommitment, saveIncome, upsertCandidates } from '../planWrite';
import { ensureBufferGoal } from '../buffer';
import type { Candidate } from '@/engine/recurring';

const salary: Candidate = { kind: 'income', merchantKey: 'iban:NL01', displayName: 'Werkgever B.V.', cadence: 'monthly', medianAmountCents: 245000, typicalDay: 24, typicalMonth: null, occurrences: 6, firstSeen: '2026-04-24', lastSeen: '2026-09-24', seen: [], confidence: 1, suggestedCategoryId: null, role: 'primary-income' };

async function withFixedCosts() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [wonen] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen'));
  await saveCommitment(db, { label: 'Huur', amountCents: 150000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: wonen.id });
  await saveCommitment(db, { label: 'Gemeente', amountCents: 9000, cadence: 'quarterly', dueDay: 1, dueMonth: null, categoryId: wonen.id });
  await saveCommitment(db, { label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryId: wonen.id });
  return db;
}

test('a detected primary income is recorded and sets payday 24 and creates Buffer: 1 × monthly fixed costs, 10 % contribution', async () => {
  const db = await withFixedCosts();
  await db.insert(accounts).values({ name: 'ABN AMRO spaar', role: 'savings', inBudget: 0, provider: 'camt', iban: 'NL00ABNA0000005678', currency: 'EUR', createdAt: 't' } as any);
  await upsertCandidates(db, [salary], new Set());
  expect(await getSetting<number>(db, 'payday')).toBe(24);
  const buffers = (await db.select().from(goals)).filter((g) => g.isBuffer);
  expect(buffers).toHaveLength(1);
  // 150000 + 9000 / 3 + 24000 / 12 = 155000
  expect(buffers[0]).toEqual(expect.objectContaining({ label: 'Buffer', targetCents: 155000, monthlyContributionCents: 24500, active: 1 }));
  expect(buffers[0].savingsAccountId).not.toBeNull();
  expect(await ensureBufferGoal(db)).toBe(buffers[0].id);
  expect((await db.select().from(goals)).filter((g) => g.isBuffer)).toHaveLength(1);
});

test('making an income primary in the Income sheet does the same; no primary income → no Buffer', async () => {
  const db = await withFixedCosts();
  expect(await ensureBufferGoal(db)).toBeNull();
  await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 25, month: null, makePrimary: true });
  expect(await getSetting<number>(db, 'payday')).toBe(25);
  expect((await db.select().from(goals))[0]).toEqual(expect.objectContaining({ isBuffer: 1, monthlyContributionCents: 33000, savingsAccountId: null }));
});

test('a detected non-primary income leaves payday alone', async () => {
  const db = await withFixedCosts();
  await upsertCandidates(db, [{ ...salary, role: null, merchantKey: 'iban:NL02', displayName: 'Toeslag', medianAmountCents: 12000 }], new Set());
  expect(await getSetting(db, 'payday')).toBeNull();
});

// Once there is a payday the Dutch yearly costs follow, as fixed costs with a reserve (Clarity C6). They are estimates, so the Buffer's target leaves them out (P-14).
const seeded = async (db: Awaited<ReturnType<typeof withFixedCosts>>) => (await db.select().from(commitments)).filter((c) => c.merchantKey?.startsWith('calendar:'));
const target = async (db: Awaited<ReturnType<typeof withFixedCosts>>) => (await db.select().from(goals)).find((g) => g.isBuffer)?.targetCents;
test('a main income seeds the yearly costs once, and the target of the Buffer is without them', async () => {
  const db = await withFixedCosts();
  await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 25, month: null, makePrimary: true });
  expect([(await seeded(db)).length, await target(db)]).toEqual([6, 155000]);
  await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 26, month: null, makePrimary: true });
  expect([(await seeded(db)).length, await target(db)]).toEqual([6, 155000]);
});

test('with nothing but seeded yearly costs, also one the owner edited, the Buffer waits for a real fixed cost', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const income = () => saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 25, month: null, makePrimary: true });
  await income();
  const [first] = await seeded(db);
  await saveCommitment(db, { id: first.id, label: first.label, amountCents: 50000, cadence: 'yearly', dueDay: 1, dueMonth: first.dueMonth, categoryId: first.categoryId });
  await income();
  expect(await target(db)).toBe(0);
});

// Final review: the salary usually comes before the fixed costs (the payday banner comes first).
test('a Buffer made before any fixed cost was recorded gets its target once fixed costs are recorded', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, makePrimary: true });
  expect((await db.select().from(goals)).find((g) => g.isBuffer)?.targetCents).toBe(0);
  await upsertCandidates(db, [{ ...salary, kind: 'commitment', merchantKey: 'name:HUUR', displayName: 'Huur', medianAmountCents: 150000, role: null }], new Set());
  expect((await db.select().from(goals)).find((g) => g.isBuffer)?.targetCents).toBe(150000);
});

test('after six closed periods the target is three months of fixed costs, rounded once', async () => {
  const db = await withFixedCosts();
  const [wonen] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen'));
  await saveCommitment(db, { label: 'Verzekering', amountCents: 10000, cadence: 'quarterly', dueDay: 1, dueMonth: 2, categoryId: wonen.id });
  await setSetting(db, 'closedCycles', 6);
  await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 25, month: null, makePrimary: true });
  expect(await target(db)).toBe(475000); // 3 x 155000 + 10000; a month rounded first (158333) would give 474999
});
