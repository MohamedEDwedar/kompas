import { eq } from 'drizzle-orm';
import { merchantRules, transactions } from '@/data/schema';
import { aliasesOf, pairDecision, recordVariant, resolveStore, setAlias } from '@/data/repos/stores';
import { upsertRule } from '@/data/repos/rules';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { CYCLE, NOW, TODAY, storeDb } from '@/test-utils/storeFixture';
import { listStores, storeDetail } from '../queries';
import { refineStores } from '../storeAi';
import { currentName, mergeStores, renameStore, setStoreCategory, splitKeys } from '../manual';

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

// ---------- Task 9: rename, merge and split (stores spec §3.3), with Jev answering at 0.95 afterwards ----------

let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? mockKey : null)) }));
beforeEach(() => { mockKey = 'ts-key'; });
/** Jev answers every match at `match`, and names the store `name` at 0.95. */
function jev(o: { match?: number; name?: string }): typeof fetch {
  const pick: Pick = (id, q) => {
    if (id.startsWith('match_')) return { yes: o.match ?? 0.1 };
    if (id.startsWith('name_')) {
      const opt = q.kind === 'choice' ? Object.entries(q.options).find(([, v]) => v === o.name)?.[0] : undefined;
      return opt ? { choice: opt, confidence: 0.95 } : { choice: 'none', confidence: 0.3 };
    }
    return undefined;
  };
  return classifierFetch(pick, []);
}
const O = { cycle: CYCLE, today: TODAY };

test('rename: the owner\'s name (trimmed, 1–40 characters) stays when Jev later picks another at 0.95', async () => {
  const { db, bank, rule } = await storeDb();
  await rule('name:KRUIDVAT', 'Kruidvat', 'overig');
  await bank('name:KRUIDVAT', '2026-09-12', -1299);
  await recordVariant(db, 'name:KRUIDVAT', 'KRUIDVAT 7788', 'bank', '2026-09-12');
  await expect(renameStore(db, 'name:KRUIDVAT', '   ', NOW)).rejects.toThrow();
  await expect(renameStore(db, 'name:KRUIDVAT', 'x'.repeat(41), NOW)).rejects.toThrow();
  await renameStore(db, 'name:KRUIDVAT', '  Mijn drogist ', NOW);
  expect(await storeDetail(db, 'name:KRUIDVAT', O)).toMatchObject({ name: 'Mijn drogist', nameSource: 'manual', categoryKey: 'overig' });
  await recordVariant(db, 'name:KRUIDVAT', 'Kruidvat', 'app', '2026-09-13'); // a new spelling: Jev is asked again
  await refineStores(db, NOW, { fetch: jev({ name: 'Kruidvat' }) });
  expect((await storeDetail(db, 'name:KRUIDVAT', O))?.name).toBe('Mijn drogist');
});

test('rename a store without a rule yet: it keeps the category it shows', async () => {
  const { db, bank, catId } = await storeDb();
  await bank('name:BAKKER', '2026-09-12', -420, { categoryId: await catId('boodschappen'), displayName: 'Bakker' });
  await renameStore(db, 'name:BAKKER', 'De bakker', NOW);
  expect(await storeDetail(db, 'name:BAKKER', O)).toMatchObject({ name: 'De bakker', nameSource: 'manual', categoryKey: 'boodschappen' });
});

async function twoShops() {
  const s = await storeDb();
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await s.rule('name:AH XL', 'AH XL', 'boodschappen');
  await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await s.bank('name:AH XL', '2026-09-10', -1200);
  await s.bank('name:AH XL VEGHEL', '2026-09-08', -800);
  await setAlias(s.db, 'name:AH XL VEGHEL', 'name:AH XL', 'link', null, NOW);
  return s;
}

test('merge: every key of the other store joins this one as the owner\'s, and the totals are the sum', async () => {
  const { db } = await twoShops();
  const before = (await listStores(db, { ...O, sort: 'spend', query: '' })).reduce((a, r) => a + r.cycleCents, 0);
  expect(await mergeStores(db, 'name:AH XL VEGHEL', 'name:ALBERT HEIJN', NOW)).toBe(true); // any key of the other store
  for (const k of ['name:AH XL', 'name:AH XL VEGHEL']) expect(await resolveStore(db, k)).toBe('name:ALBERT HEIJN');
  expect((await aliasesOf(db, 'name:ALBERT HEIJN')).map((a) => [a.aliasKey, a.source])).toEqual([['name:AH XL', 'manual'], ['name:AH XL VEGHEL', 'manual']]);
  expect(await pairDecision(db, 'name:AH XL', 'name:ALBERT HEIJN')).toMatchObject({ same: true, source: 'manual' });
  const rows = await listStores(db, { ...O, sort: 'spend', query: '' });
  expect(rows.map((r) => r.key)).toEqual(['name:ALBERT HEIJN']);
  expect(rows[0].cycleCents).toBe(before);
  expect(rows[0].cycleCents).toBe(6742 + 1200 + 800);
});

test('merge into itself, or into the store it already belongs to, is refused', async () => {
  const { db } = await twoShops();
  expect(await mergeStores(db, 'name:ALBERT HEIJN', 'name:ALBERT HEIJN', NOW)).toBe(false);
  expect(await mergeStores(db, 'name:AH XL VEGHEL', 'name:AH XL', NOW)).toBe(false);
  expect(await aliasesOf(db, 'name:ALBERT HEIJN')).toEqual([]);
});

test('split: the ticked key is its own store again, and a later Jev match at 0.95 never re-merges it', async () => {
  const { db } = await twoShops();
  await mergeStores(db, 'name:AH XL', 'name:ALBERT HEIJN', NOW);
  expect(await splitKeys(db, 'name:ALBERT HEIJN', ['name:AH XL', 'name:ALBERT HEIJN'], NOW)).toBe(1); // never the store's own key
  expect(await resolveStore(db, 'name:AH XL')).toBe('name:AH XL');
  expect(await resolveStore(db, 'name:AH XL VEGHEL')).toBe('name:ALBERT HEIJN');
  expect(await pairDecision(db, 'name:AH XL', 'name:ALBERT HEIJN')).toMatchObject({ same: false, source: 'manual', answered: true });
  await refineStores(db, NOW, { fetch: jev({ match: 0.95 }) });
  expect(await resolveStore(db, 'name:AH XL')).toBe('name:AH XL');
  expect((await listStores(db, { ...O, sort: 'az', query: '' })).map((r) => r.key)).toEqual(['name:AH XL', 'name:ALBERT HEIJN']);
});

test("a store with no rule shows its newest row's name", async () => {
  const { db, bank } = await storeDb();
  await bank('name:X', '2026-09-01', -100, { displayName: 'Old Name' });
  await bank('name:X', '2026-08-01', -100, { displayName: 'Older' });
  expect(await currentName(db, 'name:X', ['name:X'])).toBe('Old Name');
});
