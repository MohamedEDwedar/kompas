import { makeTestDb } from './testDb';

// The phone (expo-sqlite 57) has SQLite 3.50.3. A newer SQLite in the tests takes statements that the phone refuses as a whole, and the page that asks stays empty.
// So better-sqlite3 is pinned to the last version with 3.50; it moves on together with expo-sqlite.
test('the tests run on the SQLite of the phone', () => {
  const { raw } = makeTestDb();
  expect(raw.prepare('select sqlite_version()').pluck().get()).toMatch(/^3\.50\./);
});
