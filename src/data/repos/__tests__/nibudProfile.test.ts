import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { referenceBudgets } from '@/data/schema';
import { getNibudProfile, saveNibudProfile } from '../nibudProfile';
import { setSetting } from '../settings';

test('the profile defaults to single, € 2.000–2.750 (decision #7); an unknown stored value falls back', async () => {
  const { db } = makeTestDb();
  expect(await getNibudProfile(db)).toEqual({ household: 'single', band: '2000-2750' });
  await setSetting(db, 'householdType', 'commune');
  expect((await getNibudProfile(db)).household).toBe('single');
});

test('saving stores both and seeds that household\'s reference amounts', async () => {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  await saveNibudProfile(db, { household: 'single', band: 'meer-3500' });
  expect(await getNibudProfile(db)).toEqual({ household: 'single', band: 'meer-3500' });
  // config/nibud.json: the four single-household amounts (boodschappen, uiteten, vervoer, kleding).
  expect(await db.select().from(referenceBudgets).where(eq(referenceBudgets.householdType, 'single'))).toHaveLength(4);
  await saveNibudProfile(db, { household: 'couple', band: 'tot-2000' });
  expect(await getNibudProfile(db)).toEqual({ household: 'couple', band: 'tot-2000' });
});
