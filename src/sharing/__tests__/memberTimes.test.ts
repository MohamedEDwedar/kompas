import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers } from '@/data/schema';
import { createHousehold } from '../household';
import { applyIncoming } from '../incoming';
import type { ChangeRecord } from '../records';
import { NOW, on, pair2 } from '../testHelpers';

let mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? mockStore.get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); mockStore.set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); mockStore.delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// COR1: who was in the household on a day must be the same on every phone, so joinedAt travels with the member and removedAt is the removal's own clock.
const M = 'c'.repeat(32), INVITER = 'a'.repeat(32);
let seq = 0;
const rec = (field: string, value: unknown, wall: number, author = INVITER): ChangeRecord =>
  ({ id: `m${++seq}`, entity: { type: 'member', shareId: M }, field, value, hlc: { wall, counter: 0, member: author }, author, keyGen: 1 });
const key = btoa('k'.repeat(32));
const member = async (db: ReturnType<typeof makeTestDb>['db']) => (await db.select().from(shareMembers).where(eq(shareMembers.id, M)))[0];

async function setup() {
  mockStore = new Map();
  const t = makeTestDb();
  await createHousehold(t.db, 'Home', 'Me', NOW);
  return t.db;
}
const JOINED = '2026-09-10T08:00:00.000Z';
const announce = (joinedAt: unknown) => [rec('_created', true, NOW.getTime() - 5), rec('name', 'Cas', NOW.getTime() - 5), rec('color', 'vers', NOW.getTime() - 5), rec('publicKey', key, NOW.getTime() - 5), rec('joinedAt', joinedAt, NOW.getTime() - 5)];

test('a member announced with a joinedAt keeps that instant, not the time this phone heard of them', async () => {
  const db = await setup();
  await applyIncoming(db, announce(JOINED), NOW);
  expect((await member(db)).joinedAt).toBe(JOINED);
});

test('a joinedAt that is not a date, or lies in the future, falls back to now', async () => {
  const db = await setup();
  await applyIncoming(db, announce('tomorrow-ish'), NOW);
  expect((await member(db)).joinedAt).toBe(NOW.toISOString());
  const db2 = await setup();
  await applyIncoming(db2, announce('2030-01-01T00:00:00.000Z'), NOW);
  expect((await member(db2)).joinedAt).toBe(NOW.toISOString());
});

test('a later record cannot move a known member\'s joinedAt', async () => {
  const db = await setup();
  await applyIncoming(db, announce(JOINED), NOW);
  await applyIncoming(db, [rec('joinedAt', '2026-01-01T00:00:00.000Z', NOW.getTime() + 5, M)], new Date(NOW.getTime() + 10));
  expect((await member(db)).joinedAt).toBe(JOINED);
});

test('a removal is dated by its own clock, however late it reaches this phone', async () => {
  const db = await setup();
  await applyIncoming(db, announce(JOINED), NOW);
  const left = NOW.getTime() + 3_600_000;
  await applyIncoming(db, [rec('_deleted', true, left, M)], new Date(left + 5 * 86_400_000));
  expect((await member(db)).removedAt).toBe(new Date(left).toISOString());
});

test('both phones of a pairing agree on every member\'s joinedAt', async () => {
  const t = await pair2([]);
  const read = (p: typeof t.a) => on(p, async () => (await p.db.select({ id: shareMembers.id, joinedAt: shareMembers.joinedAt }).from(shareMembers)).sort((x, y) => x.id.localeCompare(y.id)));
  const a = await read(t.a), b = await read(t.b);
  expect(a).toHaveLength(2);
  expect(b).toEqual(a);
});
