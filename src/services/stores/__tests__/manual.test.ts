import { eq } from 'drizzle-orm';
import { merchantRules, transactions } from '@/data/schema';
import { setAlias } from '@/data/repos/stores';
import { upsertRule } from '@/data/repos/rules';
import { CYCLE, NOW, TODAY, storeDb } from '@/test-utils/storeFixture';
import { storeDetail } from '../queries';
import { setStoreCategory } from '../manual';

// Winkels (stores spec §3.2 actions, §2.5.6): the owner's choices for a whole store always win and are never
// overwritten by the AI.

test('Change category: the store and every key joined to it take the category; hand-set rows keep theirs; the AI never overrides it', async () => {
  const s = await storeDb();
  const { db, bank, rule, catId } = s;
  await rule('name:ALBERT HEIJN', 'Albert Heijn', 'overig');
  await bank('name:ALBERT HEIJN', '2026-09-12', -6742, { categoryId: await catId('overig'), categorySource: 'llm' });
  await bank('name:AH TO GO', '2026-09-10', -420, { categoryId: await catId('overig'), categorySource: 'rule' });
  const handSet = await bank('name:AH TO GO', '2026-09-09', -300, { categoryId: await catId('uiteten'), categorySource: 'manual' });
  await setAlias(db, 'name:AH TO GO', 'name:ALBERT HEIJN', 'ai', 0.9, NOW);

  const applied = await setStoreCategory(db, 'name:AH TO GO', await catId('boodschappen'));
  expect(applied).toBe(2);
  const [r] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:ALBERT HEIJN'));
  expect(r).toMatchObject({ source: 'manual', categoryId: await catId('boodschappen'), displayName: 'Albert Heijn' });
  expect((await db.select().from(transactions).where(eq(transactions.id, handSet)))[0].categoryId).toBe(await catId('uiteten'));
  expect((await storeDetail(db, 'name:ALBERT HEIJN', { cycle: CYCLE, today: TODAY }))?.categoryKey).toBe('boodschappen');

  // A later AI label (storeLabel@v1 writes through upsertRule as llm) leaves the owner's category.
  await upsertRule(db, { merchantKey: 'name:ALBERT HEIJN', displayName: 'Albert Heijn', categoryId: await catId('uiteten'), confidence: 0.95, source: 'llm', promptVersion: 'storeLabel@v1' });
  expect((await storeDetail(db, 'name:ALBERT HEIJN', { cycle: CYCLE, today: TODAY }))?.categoryKey).toBe('boodschappen');
});
