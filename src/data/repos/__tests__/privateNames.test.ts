import { makeTestDb } from '@/data/__tests__/testDb';
import { settings, shareMembers } from '@/data/schema';
import { log } from '@/lib/log';
import { getSetting, setSetting } from '../settings';
import { keepNames, NAMES_KEY, privateNames } from '../privateNames';

const member = (id: string, name: string) => ({ id, name, color: 'c1', publicKey: 'k', joinedAt: 't' });
type Db = ReturnType<typeof makeTestDb>['db'];
/** The setting as it stands in the table, whatever it holds. */
const store = (db: Db, value: string) => db.insert(settings).values({ key: NAMES_KEY, value, updatedAt: 't' }).onConflictDoUpdate({ target: settings.key, set: { value } });
const stored = async (db: Db) => (await db.select().from(settings)).find((r) => r.key === NAMES_KEY)?.value;

test('the household and what the owner added, each name once', async () => {
  const { db } = makeTestDb();
  expect(await privateNames(db)).toEqual([]);
  await db.insert(shareMembers).values([member('a', 'Noor'), member('b', 'Emre')]);
  await setSetting(db, NAMES_KEY, ['Karin Bloemen', 'Noor']);
  expect((await privateNames(db))!.sort()).toEqual(['Emre', 'Karin Bloemen', 'Noor']);
});

test('a setting that is a text holds names all the same; an empty one holds none', async () => {
  const { db } = makeTestDb();
  await setSetting(db, NAMES_KEY, 'Noor de Wit, Emre;Fatma\nYusuf');
  expect(await privateNames(db)).toEqual(['Noor de Wit', 'Emre', 'Fatma', 'Yusuf']);
  for (const value of [null, '', [], ['', ' ']]) {
    await setSetting(db, NAMES_KEY, value);
    expect([value, await privateNames(db)]).toEqual([value, []]);
  }
});

test('S-32: a list nobody can read is not "no names": null, and the log holds no letter of it', async () => {
  const { db } = makeTestDb();
  await db.insert(shareMembers).values(member('a', 'Yusuf'));
  for (const value of ['["Noor de Wit","Emr', 'Noor, Emre', '', '{"a":"Noor"}', '7', 'true', '[1,"Noor"]', '[["Noor"]]', '[null]']) {
    log.clear();
    await store(db, value);
    expect([value, await privateNames(db)]).toEqual([value, null]);
    expect(log.entries().map((e) => e.msg)).toEqual(['translate.names unreadable']);
    expect(JSON.stringify(log.entries())).not.toMatch(/noor|emr|yusuf/i);
  }
});

test('keepNames adds what is new and loses nothing, a text included', async () => {
  const { db } = makeTestDb();
  await keepNames(db, []);
  expect(await getSetting(db, NAMES_KEY)).toBeNull();
  await setSetting(db, NAMES_KEY, 'Noor');
  await keepNames(db, ['Emre', 'Noor', ' ']);
  expect(await getSetting(db, NAMES_KEY)).toEqual(['Noor', 'Emre']);
});

test('S-32: keepNames leaves a list nobody can read as it is; a new list takes its place', async () => {
  const { db } = makeTestDb();
  for (const value of ['["Noor","Emr', '{"a":"Noor"}']) {
    await store(db, value);
    await keepNames(db, ['Fatma']);
    expect([await stored(db), await privateNames(db)]).toEqual([value, null]);
  }
  await setSetting(db, NAMES_KEY, ['Noor', 'Emre']);
  expect(await privateNames(db)).toEqual(['Noor', 'Emre']);
});
