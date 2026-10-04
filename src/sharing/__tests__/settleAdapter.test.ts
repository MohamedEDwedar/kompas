import { makeTestDb } from '@/data/__tests__/testDb';
import { shareSettlements } from '@/data/schema';
import { createHouseholdRow, addMember } from '../repo';
import { settleAdapter } from '../adapters/settle';
import { log } from '@/lib/log';
import { NOW } from '../testHelpers';

const A = 'a'.repeat(32), B = 'b'.repeat(32);
const ctx = { author: A, createdBy: A, now: NOW }; // A is the creditor of `ok`
async function db2() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: A, now: NOW });
  await addMember(t.db, { id: A, name: 'Sam', color: 'brand', publicKey: 'x', joinedAt: NOW.toISOString() });
  await addMember(t.db, { id: B, name: 'Sara', color: 'vers', publicKey: 'x', joinedAt: NOW.toISOString() });
  return t.db;
}
const ok = { fromId: B, toId: A, amountCents: 5000, day: '2026-10-04' };

test('a valid settle is stored with no transaction', async () => {
  const db = await db2();
  expect((await settleAdapter.apply(db, 'x1', ok, ctx)).area).toBe('plan');
  expect((await db.select().from(shareSettlements))[0]).toMatchObject({ fromId: B, toId: A, amountCents: 5000, day: '2026-10-04', transactionId: null, shareId: 'x1' });
});

test('Review Focus 2: bad settles are rejected and write no row', async () => {
  const db = await db2();
  const bad = [
    { ...ok, fromId: 'c'.repeat(32) }, { ...ok, toId: 'c'.repeat(32) }, { ...ok, toId: B }, { ...ok, amountCents: 0 }, { ...ok, amountCents: -5 },
    { ...ok, amountCents: 1.5 }, { ...ok, amountCents: 100_000_001 }, { ...ok, day: 'yesterday' }, { fromId: B, toId: A },
  ];
  for (const f of bad) {
    await expect(settleAdapter.apply(db, 'x1', f, ctx)).rejects.toThrow();
    expect(await db.select().from(shareSettlements)).toEqual([]);
  }
});

test('remove deletes; read has only shareable fields', async () => {
  const db = await db2();
  const { localId } = await settleAdapter.apply(db, 'x1', ok, ctx);
  expect(Object.keys((await settleAdapter.read(db, localId))!).sort()).toEqual(['amountCents', 'day', 'fromId', 'toId']);
  await settleAdapter.remove(db, localId, ctx);
  expect(await db.select().from(shareSettlements)).toEqual([]);
});

test('ruling 8: a settle whose author is not the creditor is dropped and logged without contents; an edit by the creditor applies', async () => {
  const db = await db2();
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => {});
  await expect(settleAdapter.apply(db, 'x1', ok, { ...ctx, createdBy: B })).rejects.toThrow();
  await expect(settleAdapter.apply(db, 'x1', ok, { author: 'third', now: NOW })).rejects.toThrow();
  expect(await db.select().from(shareSettlements)).toEqual([]);
  expect(warn).toHaveBeenCalledWith('share: settle by non-creditor dropped');
  warn.mockRestore();
  await settleAdapter.apply(db, 'x1', ok, ctx);
  expect(await db.select().from(shareSettlements)).toHaveLength(1);
});
