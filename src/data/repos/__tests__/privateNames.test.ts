import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers } from '@/data/schema';
import { getSetting, setSetting } from '../settings';
import { keepNames, NAMES_KEY, privateNames } from '../privateNames';

const member = (id: string, name: string) => ({ id, name, color: 'c1', publicKey: 'k', joinedAt: 't' });

test('the household and what the owner added, each name once', async () => {
  const { db } = makeTestDb();
  expect(await privateNames(db)).toEqual([]);
  await db.insert(shareMembers).values([member('a', 'Noor'), member('b', 'Emre')]);
  await setSetting(db, NAMES_KEY, ['Karin Bloemen', 'Noor']);
  expect((await privateNames(db)).sort()).toEqual(['Emre', 'Karin Bloemen', 'Noor']);
});

test('a setting that is a text holds names all the same; anything else holds none', async () => {
  const { db } = makeTestDb();
  await setSetting(db, NAMES_KEY, 'Noor de Wit, Emre;Fatma\nYusuf');
  expect(await privateNames(db)).toEqual(['Noor de Wit', 'Emre', 'Fatma', 'Yusuf']);
  for (const value of [null, 7, { a: 'Noor' }, [1, null, '']]) {
    await setSetting(db, NAMES_KEY, value);
    expect(await privateNames(db)).toEqual([]);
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
