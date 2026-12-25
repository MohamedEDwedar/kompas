import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers, shareOutbox, shoppingLists, wishlist } from '@/data/schema';
import { addMember, createHouseholdRow, getHousehold } from '../repo';
import { editMember, setCarrier, shareCounts } from '../settings';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));
const NOW = new Date('2026-10-04T10:00:00.000Z');

async function household() {
  const { db } = makeTestDb();
  await createHouseholdRow(db, { name: 'Thuis', myMemberId: 'a'.repeat(32), now: NOW });
  await addMember(db, { id: 'a'.repeat(32), name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: 'x' });
  await addMember(db, { id: 'b'.repeat(32), name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: 'x' });
  return db;
}
const member = async (db: Awaited<ReturnType<typeof household>>, id: string) => (await db.select().from(shareMembers).where(eq(shareMembers.id, id)))[0];

test('setCarrier stores an enabled carrier and refuses an unknown or disabled id', async () => {
  const db = await household();
  await setCarrier(db, 'file');
  expect((await getHousehold(db))!.carrier).toBe('file');
  await expect(setCarrier(db, 'typo')).rejects.toThrow(/unknown carrier/);
  await expect(setCarrier(db, 'drive')).rejects.toThrow(/unknown carrier/); // disabled in config
  expect((await getHousehold(db))!.carrier).toBe('file');
});

test('editMember: another member is only how this phone shows them; me also travels as records', async () => {
  const db = await household();
  await editMember(db, { id: 'b'.repeat(32), name: ' Sarah ', color: 'koffie', me: false }, NOW);
  expect(await member(db, 'b'.repeat(32))).toMatchObject({ name: 'Sarah', color: 'koffie' });
  await editMember(db, { id: 'a'.repeat(32), name: 'Mohamed', color: 'kleding', me: true }, NOW);
  expect(await member(db, 'a'.repeat(32))).toMatchObject({ name: 'Mohamed', color: 'kleding' });
  // U7: my colour leaves as a record too, the other member's does not
  const fields = (await db.select().from(shareOutbox)).map((o) => JSON.parse(o.record) as { field: string; entity: { shareId: string } });
  expect(fields.filter((f) => f.field === 'color').map((f) => f.entity.shareId)).toEqual(['a'.repeat(32)]);
  await editMember(db, { id: 'b'.repeat(32), name: '  ', color: 'vers', me: false }, NOW); // an empty name changes nothing
  expect((await member(db, 'b'.repeat(32))).name).toBe('Sarah');
});

test('shareCounts counts lists and wishes', async () => {
  const { db } = makeTestDb();
  expect(await shareCounts(db)).toEqual({ list: 0, wish: 0, one: null });
  await db.insert(shoppingLists).values({ name: 'Weekly', rhythm: 'week', startsOn: 'x', endsOn: 'x', createdAt: 'x', updatedAt: 'x' });
  await db.insert(wishlist).values({ label: 'Bike', amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' });
  expect(await shareCounts(db)).toEqual({ list: 1, wish: 1, one: null });
});
