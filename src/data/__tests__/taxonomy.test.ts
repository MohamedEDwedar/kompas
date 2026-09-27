import { eq, getTableColumns } from 'drizzle-orm';
import * as schema from '../schema';
import { SUBCATEGORIES, itemKindOf } from '../seed/subcategories';
import { makeTestDb } from './testDb';
import { seedTaxonomyAndRules } from '../seed';

test('taxonomy tables and columns exist', () => {
  expect(getTableColumns(schema.products).canonicalName.isUnique).toBe(true);
  expect(getTableColumns(schema.productAliases).nameNorm.isUnique).toBe(true);
  expect(getTableColumns(schema.receiptItems).productId).toBeDefined();
  expect(getTableColumns(schema.receiptItems).needsReview).toBeDefined();
  expect(getTableColumns(schema.transactions).subcategoryId).toBeDefined();
  expect(getTableColumns(schema.merchantRules).subcategoryId).toBeDefined();
});
test('seed has the §26.1 groceries subcategories with discretionary flags', () => {
  const g = SUBCATEGORIES.filter((s) => s.category === 'boodschappen').map((s) => s.name);
  expect(g).toEqual(expect.arrayContaining(['Fruit', 'Groente', 'Zuivel & eieren', 'Vlees & vis', 'Brood', 'Snacks & zoet', 'Frisdrank & koffie', 'Alcohol', 'Kant-en-klaar', 'Huishouden', 'Verzorging', 'Non-food', 'Statiegeld & korting', 'Onbekend']));
  expect(SUBCATEGORIES.find((s) => s.name === 'Snacks & zoet')!.discretionary).toBe(true);
  expect(SUBCATEGORIES.find((s) => s.name === 'Fruit')!.discretionary).toBe(false);
  expect(SUBCATEGORIES.filter((s) => s.category === 'uiteten').map((s) => s.name)).toEqual(['Restaurant', 'Café', 'Fastfood', 'Bezorging']);
});
test('item kind derives from the subcategory', () => {
  expect(itemKindOf('Snacks & zoet')).toBe('snack');
  expect(itemKindOf('Fruit')).toBe('fresh');
  expect(itemKindOf('Brood')).toBe('staple');
  expect(itemKindOf('Onbekend')).toBe('other');
});
test('the taxonomy seed writes the subcategories once', async () => {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const n = (await db.select().from(schema.subcategories)).length;
  expect(n).toBe(SUBCATEGORIES.length);
  await seedTaxonomyAndRules(db);
  expect((await db.select().from(schema.subcategories)).length).toBe(n);
  const [fruit] = await db.select({ cat: schema.categories.key }).from(schema.subcategories).innerJoin(schema.categories, eq(schema.subcategories.categoryId, schema.categories.id)).where(eq(schema.subcategories.name, 'Fruit'));
  expect(fruit.cat).toBe('boodschappen');
});
