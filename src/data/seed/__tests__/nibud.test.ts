import { eq } from 'drizzle-orm';
import nibud from '../../../../config/nibud.json';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { budgets, categories } from '@/data/schema';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { setSetting } from '@/data/repos/settings';
import { referenceRows, seedReferenceBudgets } from '../nibud';

test('every household lists every variable category; the prototype amounts are the single household\'s', () => {
  const keys = ['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig'];
  for (const h of Object.values(nibud.households)) for (const k of keys) expect(k in h).toBe(true);
  const rows = referenceRows(nibud, 'single', { boodschappen: 1, uiteten: 2, vervoer: 5, kleding: 6, overig: 7 });
  expect(rows.map((r) => [r.categoryId, r.monthlyCents])).toEqual([[1, 42000], [2, 6000], [5, 11000], [6, 7000]]); // nulls are left out
});

test('seeding is idempotent, and budgets read their Nibud line from the household type', async () => {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  expect(await seedReferenceBudgets(db, 'single')).toEqual({ inserted: 4, updated: 0 });
  expect(await seedReferenceBudgets(db, 'single')).toEqual({ inserted: 0, updated: 4 });
  const [ah] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'boodschappen'));
  const [bez] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'bezorgd'));
  await db.insert(budgets).values([{ categoryId: ah.id, limitCents: 48000, createdAt: 't' }, { categoryId: bez.id, limitCents: 6000, createdAt: 't' }]);
  await setSetting(db, 'householdType', 'single');
  const rows = await listBudgetsWithSpend(db, '2026-08-24', '2026-09-23');
  expect(rows.map((r) => [r.key, r.referenceCents])).toEqual([['boodschappen', 42000], ['bezorgd', null]]);
});
