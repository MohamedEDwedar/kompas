import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareFields, shareHousehold, shareMembers, shareOutbox, shareState, shoppingItems, shoppingLists, wishlist } from '@/data/schema';
import { log } from '@/lib/log';
import { encodeBatch } from '../batch';
import { newHouseholdKey } from '../crypto';
import { createHousehold, loadKeys } from '../household';
import { applyBatch, applyBatchDetailed, applyIncoming } from '../incoming';
import type { ChangeRecord, SharedType } from '../records';
import { setSharedType } from '../repo';
import { NOW } from '../testHelpers';

let mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/secureStore', () => ({
  getSecret: async (k: string) => mockStore.get(k) ?? null,
  setSecret: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteSecret: async (k: string) => { mockStore.delete(k); },
}));

const SID = (n: number) => String(n).padStart(32, '0');
let seq = 0;
const rec = (type: SharedType, shareId: string, field: string, value: unknown, wall: number, author = 'aaaaaaaaaaaaaaaa'): ChangeRecord =>
  ({ id: `r${++seq}`, entity: { type, shareId }, field, value, hlc: { wall, counter: 0, member: author }, author, keyGen: 1 });
const T0 = NOW.getTime();

async function setup(types: SharedType[] = ['wish', 'list']) {
  mockStore = new Map();
  const t = makeTestDb();
  const { householdId } = await createHousehold(t.db, 'Home', 'Me', NOW);
  for (const ty of types) await setSharedType(t.db, ty, true);
  return { ...t, householdId };
}
const wishes = (db: Awaited<ReturnType<typeof setup>>['db']) => db.select().from(wishlist);

test('records create a wish, write no outbox row, and the second apply changes nothing', async () => {
  const { db } = await setup();
  const rs = [rec('wish', SID(1), '_created', true, T0 - 5), rec('wish', SID(1), 'label', 'Bike', T0 - 5), rec('wish', SID(1), 'amountCents', 4000, T0 - 5)];
  const first = await applyIncoming(db, rs, NOW);
  expect(first.applied).toBe(3);
  expect([...first.areas]).toEqual(['plan']);
  expect((await wishes(db)).map((w) => [w.label, w.amountCents, w.shareId])).toEqual([['Bike', 4000, SID(1)]]);
  expect(await db.select().from(shareOutbox)).toHaveLength(0);
  const second = await applyIncoming(db, rs, NOW);
  expect(second.applied).toBe(0);
  expect(await wishes(db)).toHaveLength(1);
});

test('last writer wins per field regardless of arrival order; a tombstone removes the row; an older edit cannot revive it', async () => {
  const { db } = await setup();
  await applyIncoming(db, [rec('wish', SID(1), 'label', 'New', T0 - 1), rec('wish', SID(1), 'amountCents', 100, T0 - 1)], NOW);
  await applyIncoming(db, [rec('wish', SID(1), 'label', 'Old', T0 - 9)], NOW);
  expect((await wishes(db))[0].label).toBe('New');
  const r = await applyIncoming(db, [rec('wish', SID(1), '_deleted', true, T0 - 0)], NOW);
  expect(r.applied).toBe(1);
  expect(await wishes(db)).toHaveLength(0);
  await applyIncoming(db, [rec('wish', SID(1), 'label', 'Zombie', T0 - 2)], NOW);
  expect(await wishes(db)).toHaveLength(0);
  await applyIncoming(db, [rec('wish', SID(1), '_created', true, T0 + 5), rec('wish', SID(1), 'label', 'Back', T0 + 5)], NOW);
  expect((await wishes(db)).map((w) => w.label)).toEqual(['Back']);
});

test('records of a switched-off type, fields outside the allowlist and malformed records are skipped', async () => {
  const { db } = await setup(['wish']);
  const bad = { ...rec('wish', 'not-hex', 'label', 'X', T0), id: 'bad' };
  const r = await applyIncoming(db, [rec('list', SID(2), 'name', 'Groceries', T0), rec('wish', SID(1), 'transactionId', 7, T0), rec('wish', SID(1), 'label', 'Ok', T0), bad], NOW);
  expect(r.applied).toBe(1);
  expect(await db.select().from(shoppingLists)).toHaveLength(0);
  expect((await wishes(db)).map((w) => [w.label, w.transactionId])).toEqual([['Ok', null]]);
});

test('lists apply before items in a batch; an item whose list is missing waits and lands with the next batch', async () => {
  const { db } = await setup();
  const item = [rec('listItem', SID(11), '_created', true, T0 - 3), rec('listItem', SID(11), 'listShareId', SID(10), T0 - 3), rec('listItem', SID(11), 'text', 'Milk', T0 - 3)];
  const early = await applyIncoming(db, item, NOW);
  expect(early.applied).toBe(0);
  expect(await db.select().from(shoppingItems)).toHaveLength(0);
  expect(await db.select().from(shareFields).where(eq(shareFields.shareId, SID(11)))).toHaveLength(0); // nothing recorded as applied
  const list = [rec('list', SID(10), '_created', true, T0 - 4), rec('list', SID(10), 'name', 'Groceries', T0 - 4)];
  const r = await applyIncoming(db, list, NOW);
  expect(r.applied).toBe(5); // the list's 2 and the parked item's 3
  expect((await db.select().from(shoppingItems)).map((i) => i.text)).toEqual(['Milk']);
  expect((await applyIncoming(db, [], NOW)).applied).toBe(0);
});

test('item and list in one batch, items listed first, still apply', async () => {
  const { db } = await setup();
  const rs = [rec('listItem', SID(11), 'listShareId', SID(10), T0), rec('listItem', SID(11), 'text', 'Eggs', T0), rec('list', SID(10), 'name', 'Home', T0)];
  expect((await applyIncoming(db, rs, NOW)).applied).toBe(3);
  expect((await db.select().from(shoppingItems)).map((i) => i.text)).toEqual(['Eggs']);
});

test('records stamped past the drift limit are dropped and logged by count only; the local clock moves past applied ones', async () => {
  const { db } = await setup();
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => undefined);
  const far = T0 + 2 * 24 * 3600 * 1000;
  const r = await applyIncoming(db, [rec('wish', SID(1), 'label', 'Secret', far), rec('wish', SID(2), 'label', 'Fine', T0 + 1000)], NOW);
  expect(r.applied).toBe(1);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(warn.mock.calls)).not.toContain('Secret');
  expect(warn.mock.calls[0][1]).toEqual({ dropped: 1 });
  const clock = (await db.select().from(shareState)).find((s) => s.memberId !== 'aaaaaaaaaaaaaaaa')!;
  expect(Number(clock.hlc.slice(0, 13))).toBeGreaterThanOrEqual(T0 + 1000);
  warn.mockRestore();
});

test('applyBatch drops replays and batches of an old key generation, logging no contents', async () => {
  const { db, householdId } = await setup();
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => undefined);
  const k1 = (await loadKeys(db)).get(1)!;
  const batch = (rs: ChangeRecord[], keyGen: number, key: Uint8Array, id: string) => encodeBatch(rs, key, { householdId, keyGen, batchId: id });
  const A = '11111111-1111-1111-1111-111111111111';
  const b1 = batch([rec('wish', SID(1), 'label', 'Bike', T0)], 1, k1, A);
  expect((await applyBatch(db, b1, NOW))!.applied).toBe(1);
  expect(await applyBatch(db, b1, NOW)).toBeNull(); // replay
  await db.update(shareHousehold).set({ keyGen: 2 });
  const REMOVED = 'b'.repeat(32);
  await db.insert(shareMembers).values({ id: REMOVED, name: 'Gone', color: 'vers', publicKey: 'x', joinedAt: 'x', removedAt: 'x' });
  const old = batch([rec('wish', SID(3), 'label', 'FromRemoved', T0, REMOVED)], 1, k1, '22222222-2222-2222-2222-222222222222');
  expect(await applyBatch(db, old, NOW)).toBeNull();
  expect((await wishes(db)).map((w) => w.label)).toEqual(['Bike']);
  expect(warn).toHaveBeenCalledWith('share: batch of an old key generation from a removed member dropped', { keyGen: 1, current: 2, records: 1 });
  expect(JSON.stringify(warn.mock.calls)).not.toContain('FromRemoved');
  warn.mockRestore();
});

test('R-B: a lagging active old-generation batch is applied; a removed member is dropped; keys can be passed in (S9)', async () => {
  const { db, householdId } = await setup();
  const k1 = (await loadKeys(db)).get(1)!;
  const LAG = 'c'.repeat(32), GONE = 'd'.repeat(32);
  await db.insert(shareMembers).values([{ id: LAG, name: 'Lag', color: 'vers', publicKey: 'x', joinedAt: 'x' }, { id: GONE, name: 'Gone', color: 'vers', publicKey: 'x', joinedAt: 'x', removedAt: 'x' }]);
  await db.update(shareHousehold).set({ keyGen: 2 });
  const mk = (rs: ChangeRecord[], id: string) => encodeBatch(rs, k1, { householdId, keyGen: 1, batchId: id });
  const keys = new Map([[1, k1]]);
  const ok = await applyBatchDetailed(db, mk([rec('wish', SID(5), 'label', 'Lagging', T0, LAG)], '33333333-3333-3333-3333-333333333333'), NOW, keys);
  expect(ok).toMatchObject({ status: 'applied', applied: 1 });
  expect((await wishes(db)).map((w) => w.label)).toEqual(['Lagging']);
  const bad = await applyBatchDetailed(db, mk([rec('wish', SID(6), 'label', 'Forged', T0, GONE)], '44444444-4444-4444-4444-444444444444'), NOW, keys);
  expect(bad).toEqual({ status: 'rejected' });
  expect((await wishes(db)).map((w) => w.label)).toEqual(['Lagging']);
});

test('S1: a batch of a generation this phone does not hold is refused before decrypting; a future one waits', async () => {
  const { db, householdId } = await setup();
  const k = newHouseholdKey();
  const b = (gen: number) => encodeBatch([rec('wish', SID(1), 'label', 'X', T0)], k, { householdId, keyGen: gen, batchId: '55555555-5555-5555-5555-555555555555' });
  expect(await applyBatchDetailed(db, b(1), NOW)).toEqual({ status: 'rejected' }); // wrong key for generation 1: tampered
  expect(await applyBatchDetailed(db, b(2), NOW)).toEqual({ status: 'future-key' });
});
