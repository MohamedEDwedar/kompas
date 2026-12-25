import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { addChars, canSpend, charsThisMonth, monthKey, monthUsedUp } from '../usage';

const OCT = new Date('2026-10-10T09:00:00Z');

test('characters are counted per calendar month and the stop is at 450,000', async () => {
  const { db } = makeTestDb();
  expect(monthKey(OCT)).toBe('translate.chars.2026-10');
  expect(await charsThisMonth(db, OCT)).toBe(0);
  await addChars(db, OCT, 449_000);
  expect(await canSpend(db, OCT, 1000)).toBe(true);
  expect(await canSpend(db, OCT, 1001)).toBe(false);
  expect(await charsThisMonth(db, new Date('2026-11-01T12:00:00Z'))).toBe(0); // a new month starts at zero
});
test('the month is the Amsterdam month', async () => {
  const { db } = makeTestDb();
  await addChars(db, new Date('2026-10-31T23:30:00Z'), 10); // 00:30 on 1 November in Amsterdam
  expect(await charsThisMonth(db, new Date('2026-11-01T00:30:00Z'))).toBe(10);
  expect(await charsThisMonth(db, OCT)).toBe(0);
});
test('two counts at the same time both count', async () => {
  const { db } = makeTestDb();
  await Promise.all([addChars(db, OCT, 100), addChars(db, OCT, 20), addChars(db, OCT, 3)]);
  expect(await charsThisMonth(db, OCT)).toBe(123);
});
test('a damaged counter reads as zero and counts on', async () => {
  const { db } = makeTestDb();
  await setSetting(db, monthKey(OCT), 'x');
  expect(await charsThisMonth(db, OCT)).toBe(0);
  await addChars(db, OCT, 5);
  expect(await charsThisMonth(db, OCT)).toBe(5);
});
test('the page and the gate agree on "the limit is reached": with fewer than 100 characters left nothing more goes', async () => {
  const { db } = makeTestDb();
  await addChars(db, OCT, 449_900);
  expect([monthUsedUp(await charsThisMonth(db, OCT)), await canSpend(db, OCT, 100)]).toEqual([false, true]);
  await addChars(db, OCT, 1);
  expect([monthUsedUp(await charsThisMonth(db, OCT)), await canSpend(db, OCT, 5)]).toEqual([true, false]);
});
test('S-57: what goes to the owner’s model has its own count and its own stop', async () => {
  const { db } = makeTestDb();
  expect(monthKey(OCT, 'model')).toBe('translate.modelChars.2026-10');
  await addChars(db, OCT, 449_901, 'model');
  expect([await charsThisMonth(db, OCT, 'model'), await charsThisMonth(db, OCT)]).toEqual([449_901, 0]);
  expect([await canSpend(db, OCT, 5, 'model'), await canSpend(db, OCT, 5)]).toEqual([false, true]);
  expect(await canSpend(db, new Date('2026-11-01T12:00:00Z'), 5, 'model')).toBe(true);
});
