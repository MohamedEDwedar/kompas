import { sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { addMember, clearHousehold, createHouseholdRow, getHousehold, linkFor, localIdOf, setSharedType, sharedTypes } from '../repo';
import { recordLocalChange } from '../record';
import { addTestWish, householdDb, NOW } from '../testHelpers';

const deleted: string[] = [];
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async (k: string) => { deleted.push(k); } }) }));
beforeEach(() => { deleted.length = 0; });

test('linkFor is stable, localIdOf round-trips', async () => {
  const { db } = makeTestDb();
  const a = await linkFor(db, 'wish', 7, NOW);
  expect(a).toMatch(/^[0-9a-f]{32}$/);
  expect(await linkFor(db, 'wish', 7, NOW)).toBe(a);
  expect(await linkFor(db, 'goal', 7, NOW)).not.toBe(a);
  expect(await localIdOf(db, 'wish', a)).toBe(7);
  expect(await localIdOf(db, 'wish', 'nope')).toBeNull();
});

test('sharedTypes defaults to the always-on split and settle and persists the switches', async () => {
  const { db } = makeTestDb();
  expect([...(await sharedTypes(db))].sort()).toEqual(['settle', 'split']); // no switch stored, no ShareTypes row
  await setSharedType(db, 'wish', true); await setSharedType(db, 'goal', true); await setSharedType(db, 'wish', false);
  expect([...(await sharedTypes(db))].sort()).toEqual(['goal', 'settle', 'split']);
});

test('clearHousehold empties every share table (foreign keys off), the share settings, and deletes the keys', async () => {
  const { db, raw } = await householdDb({ types: ['wish'] });
  raw.pragma('foreign_keys = OFF');
  const id = await addTestWish(db);
  await recordLocalChange(db, 'wish', id, 'created', NOW);
  await addMember(db, { id: 'm2', name: 'Sam', color: 'blue', publicKey: 'AAAA', joinedAt: 'x' });
  raw.prepare("insert into share_inbox_seen (batch_id, applied_at) values ('b', 'x')").run();
  await setSetting(db, 'share.other', 1); await setSetting(db, 'keep', 1);
  await clearHousehold(db);
  for (const t of ['share_household', 'share_members', 'share_links', 'share_fields', 'share_outbox', 'share_inbox_seen', 'share_state'])
    expect((await db.all<{ n: number }>(sql.raw(`select count(*) as n from ${t}`)))[0].n).toBe(0);
  expect((await db.all<{ key: string }>(sql`select key from settings`)).map((r) => r.key)).toEqual(['keep', 'translate.names']); // the members' names stay on the phone's list
  expect(deleted).toEqual(expect.arrayContaining(['share.key.1', 'share.member.private']));
  expect(await getHousehold(db)).toBeNull();
});

test('every key generation is deleted', async () => {
  const { db } = makeTestDb();
  await createHouseholdRow(db, { name: 'H', myMemberId: 'me', now: NOW, keyGen: 3 });
  await clearHousehold(db);
  expect(deleted).toEqual(['share.key.1', 'share.key.2', 'share.key.3', 'share.member.private', 'share.token.drive', 'share.token.onedrive']);
});
