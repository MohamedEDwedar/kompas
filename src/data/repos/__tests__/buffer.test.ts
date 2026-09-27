import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { accounts, categories, goals } from '@/data/schema';
import { getSetting } from '../settings';
import { listCandidates } from '../candidates';
import { confirmCandidate, saveCommitment, saveIncome, upsertCandidates } from '../planWrite';
import { ensureBufferGoal } from '../buffer';
import type { Candidate } from '@/engine/recurring';

const salary: Candidate = { kind: 'income', merchantKey: 'iban:NL01', displayName: 'Werkgever B.V.', cadence: 'monthly', medianAmountCents: 245000, typicalDay: 24, typicalMonth: null, occurrences: 6, firstSeen: '2026-04-24', lastSeen: '2026-09-24', seen: [], confidence: 1, suggestedCategoryId: null, role: 'primary-income' };

async function withFixedCosts() {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const [wonen] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen'));
  await saveCommitment(db, { label: 'Huur', amountCents: 150000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: wonen.id });
  await saveCommitment(db, { label: 'Gemeente', amountCents: 9000, cadence: 'quarterly', dueDay: 1, dueMonth: null, categoryId: wonen.id });
  await saveCommitment(db, { label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryId: wonen.id });
  return db;
}

test('confirming the primary-income candidate sets payday 24 and creates Buffer: 1 × monthly fixed costs, 10 % contribution', async () => {
  const db = await withFixedCosts();
  await db.insert(accounts).values({ name: 'ABN AMRO spaar', role: 'savings', inBudget: 0, provider: 'camt', iban: 'NL00ABNA0000005678', currency: 'EUR', createdAt: 't' } as any);
  await upsertCandidates(db, [salary], new Set());
  const [c] = await listCandidates(db, false);
  await confirmCandidate(db, 'income', c.id);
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

test('confirming a non-primary income candidate leaves payday alone', async () => {
  const db = await withFixedCosts();
  await upsertCandidates(db, [{ ...salary, role: null, merchantKey: 'iban:NL02', displayName: 'Toeslag', medianAmountCents: 12000 }], new Set());
  const [c] = await listCandidates(db, false);
  await confirmCandidate(db, 'income', c.id);
  expect(await getSetting(db, 'payday')).toBeNull();
});

// Phase 2 Task 6: once there is a payday, the Dutch calendar and its potjes follow.
test('a main income seeds the calendar and its provisions once', async () => {
  const db = await withFixedCosts();
  await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 25, month: null, makePrimary: true });
  const { listProvisions } = require('../provisions');
  expect((await listProvisions(db)).length).toBe(6);
  await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 26, month: null, makePrimary: true });
  expect((await listProvisions(db)).length).toBe(6);
});

// Final review: the salary is usually confirmed before the fixed costs (the payday banner comes first).
test('a Buffer made before any fixed cost was confirmed gets its target once fixed costs are confirmed', async () => {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, makePrimary: true });
  expect((await db.select().from(goals)).find((g) => g.isBuffer)?.targetCents).toBe(0);
  await upsertCandidates(db, [{ ...salary, kind: 'commitment', merchantKey: 'name:HUUR', displayName: 'Huur', medianAmountCents: 150000, role: null }], new Set());
  const [huur] = await listCandidates(db, false);
  await confirmCandidate(db, 'commitment', huur.id);
  expect((await db.select().from(goals)).find((g) => g.isBuffer)?.targetCents).toBe(150000);
});

test('"Bevestig alles" on a sure main-income candidate sets the payday like a single confirm', async () => {
  const db = await withFixedCosts();
  await upsertCandidates(db, [salary], new Set());
  const { confirmAllSure } = require('../planWrite');
  expect(await confirmAllSure(db)).toBe(1);
  expect(await getSetting<number>(db, 'payday')).toBe(24);
  expect((await db.select().from(goals)).filter((g) => g.isBuffer)).toHaveLength(1);
});
