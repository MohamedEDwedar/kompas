import taxonomy from '../taxonomy.json';
import { fixture } from '@/data/demo/fixture';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { categories, merchantRules, subcategories } from '@/data/schema';
import { seedTaxonomy } from '../index';

test('taxonomy keys are unique and cover the prototype category tokens', () => {
  const keys = taxonomy.map((c) => c.key);
  expect(new Set(keys).size).toBe(keys.length);
  for (const k of ['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig', 'inkomen', 'openstaand', 'abonnementen', 'wonen', 'verzekeringen', 'sparen']) expect(keys).toContain(k);
});

// The demo fixture's category ids are those of the taxonomy's first 22 rows, so demo and real data share ids.
test('the demo fixture categories are the first 22 taxonomy rows, every fixed cost among them', () => {
  expect((fixture.categories ?? []).map((c) => [c.id, c.key, c.kind])).toEqual(taxonomy.slice(0, 22).map((c, i) => [i + 1, c.key, c.kind]));
});

// Winkels Task 2 (stores spec §2.1): no starter rules. Stores, names and labels come from the owner's own data.
test('seedTaxonomy inserts the categories and subcategories and no merchant rules; a second run inserts nothing', async () => {
  const { db } = makeTestDb();
  expect(await seedTaxonomy(db)).toEqual({ categories: taxonomy.length });
  expect(await seedTaxonomy(db)).toEqual({ categories: 0 });
  expect(await db.select().from(categories)).toHaveLength(taxonomy.length);
  expect((await db.select().from(subcategories)).length).toBeGreaterThan(0);
  expect(await db.select().from(merchantRules)).toHaveLength(0);
});

// The test-only rule fixture still points at real categories (tests that need known merchants use it).
test('seedTestRules loads the test rule fixture with its subcategories', async () => {
  const { eq } = require('drizzle-orm');
  const { subcategoryByName } = require('@/data/repos/products');
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const n = await seedTestRules(db);
  expect(n).toBeGreaterThanOrEqual(80);
  const [shell] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:SHELL'));
  expect(shell.subcategoryId).toBe(await subcategoryByName(db, 'vervoer', 'Brandstof'));
});
