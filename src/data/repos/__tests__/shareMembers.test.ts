import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers } from '@/data/schema';
import { countActiveShareMembers, memberNames } from '../shareMembers';

test('memberNames: everybody who is or was in the household, also when the count leaves them out', async () => {
  const { db } = makeTestDb();
  expect(await memberNames(db)).toEqual([]);
  const base = { color: 'c1', publicKey: 'k', joinedAt: 't' };
  await db.insert(shareMembers).values([{ ...base, id: 'a', name: 'Noor' }, { ...base, id: 'b', name: 'Emre', removedAt: 't' }]);
  expect((await memberNames(db)).sort()).toEqual(['Emre', 'Noor']);
  expect(await countActiveShareMembers(db)).toBe(1);
});
