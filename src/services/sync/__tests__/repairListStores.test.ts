import { makeTestDb } from '@/data/__tests__/testDb';
import { createList, getList } from '@/data/repos/shopping';
import { getSetting } from '@/data/repos/settings';
import { LIST_STORES_MARKER, repairListStores } from '../steps/repairListStores';

const NOW = new Date('2026-10-04T12:00:00Z');
const mk = (db: ReturnType<typeof makeTestDb>['db'], stores: string[]) => createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-10-01', endsOn: '2026-10-07', stores }, NOW);

test('merchant keys in a list become price store ids once, one per chain; other stores and tidy lists are left', async () => {
  const { db } = makeTestDb();
  const a = await mk(db, ['name:lidl', 'name:jumbo', 'name:oost-west supermarkt b', 'name:ah - jan linders', 'name:albert heijn']);
  const b = await mk(db, ['ah', 'lidl']);
  expect(await repairListStores(db, NOW)).toBe(1);
  expect((await getList(db, a))!.storeKeys).toEqual(['lidl', 'jumbo', 'name:oost-west supermarkt b', 'ah']);
  expect((await getList(db, b))!.storeKeys).toEqual(['ah', 'lidl']);
  expect(await getSetting(db, LIST_STORES_MARKER)).toBe('done');
  const c = await mk(db, ['name:plus']); // made after the repair: not touched again
  expect(await repairListStores(db, NOW)).toBe(0);
  expect((await getList(db, c))!.storeKeys).toEqual(['name:plus']);
});
