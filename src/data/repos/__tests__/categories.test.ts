import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { CATEGORY_KEY } from '@/data/seed/categoryKeys';
import { categoryIdByKey } from '../categories';

test('categoryIdByKey: the id for a seeded key, null for a missing one; every CATEGORY_KEY is seeded', async () => {
  const { db } = makeTestDb();
  expect(await categoryIdByKey(db, 'overig')).toBeNull();
  await seedTaxonomy(db);
  for (const k of Object.values(CATEGORY_KEY)) expect(await categoryIdByKey(db, k)).toEqual(expect.any(Number));
  expect(await categoryIdByKey(db, 'nope')).toBeNull();
});
