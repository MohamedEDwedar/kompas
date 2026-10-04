import { makeTestDb } from '@/data/__tests__/testDb';
import { createList, getList } from '@/data/repos/shopping';
import { getSetting, setSetting } from '@/data/repos/settings';
import { LIST_NAMES_MARKER, repairListNames } from '../steps/repairListNames';

const NOW = new Date('2026-10-04T12:00:00Z');
type Db = ReturnType<typeof makeTestDb>['db'];
const mk = (db: Db, name: string, rhythm: 'day' | 'week' | 'month' | 'once', startsOn: string, endsOn: string) => createList(db, { name, rhythm, startsOn, endsOn, stores: [] }, NOW);

async function fixture(db: Db) {
  return {
    week: await mk(db, 'Weekboodschappen', 'week', '2026-09-28', '2026-10-04'),
    day: await mk(db, 'Dagboodschappen', 'day', '2026-10-04', '2026-10-04'),
    month: await mk(db, 'Maandvoorraad', 'month', '2026-10-01', '2026-10-31'),
    once: await mk(db, 'Boodschappen', 'once', '2026-10-04', '2026-10-04'),
    typed: await mk(db, 'Feestweek', 'week', '2026-09-28', '2026-10-04'),
  };
}
const names = async (db: Db, ids: number[]) => Promise.all(ids.map(async (id) => (await getList(db, id))!.name));

test('the four old Dutch defaults become the auto name of their own period in English; a typed name is left; a second run does nothing', async () => {
  const { db } = makeTestDb();
  const f = await fixture(db);
  expect(await repairListNames(db, NOW)).toBe(4);
  expect(await names(db, [f.week, f.day, f.month, f.once, f.typed])).toEqual(['Weekly 28 Sep – 4 Oct', 'Daily 4 Oct', 'Monthly Oct', 'Shopping 4 Oct', 'Feestweek']);
  expect(await getSetting(db, LIST_NAMES_MARKER)).toBe('done');
  const late = await mk(db, 'Weekboodschappen', 'week', '2026-10-05', '2026-10-11'); // made after the repair: owner's own
  expect(await repairListNames(db, NOW)).toBe(0);
  expect((await getList(db, late))!.name).toBe('Weekboodschappen');
});

test('the name is in the language of the settings', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'lang', 'nl');
  const f = await fixture(db);
  await repairListNames(db, NOW);
  expect(await names(db, [f.week, f.month])).toEqual(['Wekelijks 28 sep – 4 okt', 'Maandelijks okt']);
});

test('a finished list is renamed too, in the language of its own period', async () => {
  const { db } = makeTestDb();
  const f = await fixture(db);
  const { closeList } = jest.requireActual('@/data/repos/shopping');
  await closeList(db, f.week, 'done', NOW);
  expect(await repairListNames(db, NOW)).toBe(4);
  expect((await getList(db, f.week))!.name).toBe('Weekly 28 Sep – 4 Oct');
  expect((await getList(db, f.typed))!.name).toBe('Feestweek');
  expect(await repairListNames(db, NOW)).toBe(0);
});
