import taxonomy from '../taxonomy.json';
import rules from '../merchant-rules.json';
import { fixture } from '@/data/demo/fixture';
import { makeTestDb } from '@/data/__tests__/testDb';
import { categories, merchantRules } from '@/data/schema';
import { seedTaxonomyAndRules } from '../index';

test('taxonomy keys are unique and cover the prototype category tokens', () => {
  const keys = taxonomy.map((c) => c.key);
  expect(new Set(keys).size).toBe(keys.length);
  for (const k of ['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig', 'inkomen', 'openstaand', 'abonnementen', 'wonen', 'verzekeringen', 'sparen']) expect(keys).toContain(k);
});

test('every seed rule points at an existing category and has ≥ 80 entries', () => {
  const keys = new Set(taxonomy.map((c) => c.key));
  expect(rules.length).toBeGreaterThanOrEqual(80);
  for (const r of rules) { expect(keys.has(r.categoryKey)).toBe(true); expect(r.merchantKey).toMatch(/^name:[A-Z0-9&.\- ]+$/); }
  expect(new Set(rules.map((r) => r.merchantKey)).size).toBe(rules.length);
});

// The demo fixture's 13 category ids are the taxonomy's first 13 rows, so demo and real data share ids.
test('the demo fixture categories are the first 13 taxonomy rows', () => {
  expect((fixture.categories ?? []).map((c) => [c.id, c.key, c.kind])).toEqual(taxonomy.slice(0, 13).map((c, i) => [i + 1, c.key, c.kind]));
});

test('seeding is idempotent: a second run inserts nothing', async () => {
  const { db } = makeTestDb();
  expect(await seedTaxonomyAndRules(db)).toEqual({ categories: taxonomy.length, rules: rules.length });
  expect(await seedTaxonomyAndRules(db)).toEqual({ categories: 0, rules: 0 });
  expect(await db.select().from(categories)).toHaveLength(taxonomy.length);
  expect(await db.select().from(merchantRules)).toHaveLength(rules.length);
});

// Phase 4 Task 5 (§26.2 step 6): fuel brands carry the Brandstof subcategory; an older database gets it too.
test('fuel rules carry the Brandstof subcategory, also on a database seeded before Phase 4', async () => {
  const { eq } = require('drizzle-orm');
  const { subcategoryByName } = require('@/data/repos/products');
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const brandstof = await subcategoryByName(db, 'vervoer', 'Brandstof');
  const shell = async () => (await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:SHELL')))[0].subcategoryId;
  expect(brandstof).not.toBeNull();
  expect(await shell()).toBe(brandstof);
  await db.update(merchantRules).set({ subcategoryId: null }).where(eq(merchantRules.merchantKey, 'name:SHELL'));
  await seedTaxonomyAndRules(db);
  expect(await shell()).toBe(brandstof);
});
