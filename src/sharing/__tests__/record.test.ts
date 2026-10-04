import { sql } from 'drizzle-orm';
import { shareOutbox } from '@/data/schema';
import { makeTestDb } from '@/data/__tests__/testDb';
import { recordLocalChange } from '../record';
import { assertShareable } from '../shareable';
import { setSharedType } from '../repo';
import { compareHlc } from '../hlc';
import { addTestWish, householdDb, NOW, outbox, setPrivate } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async () => undefined }) }));

test('a wish edit makes one outbox record per field with a ticking HLC; a private wish none; a switched-off type none; no household none', async () => {
  const { db } = await householdDb({ types: ['wish'] });
  const id = await addTestWish(db);
  await recordLocalChange(db, 'wish', id, 'created', NOW);
  await db.delete(shareOutbox); // the row is out; what follows is an edit
  expect(await recordLocalChange(db, 'wish', id, { label: 'Bike', amountCents: 40000 }, NOW)).toBe(2);
  const rows = (await outbox(db)).map((r) => JSON.parse(r.record));
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ author: 'me', keyGen: 1, hlc: { wall: NOW.getTime(), member: 'me' } });
  expect(compareHlc(rows[0].hlc, rows[1].hlc)).toBeLessThan(0);
  await setPrivate(db, id, true);
  expect(await recordLocalChange(db, 'wish', id, { label: 'Bike 2' }, NOW)).toBe(0);
  await setSharedType(db, 'wish', false); await setPrivate(db, id, false);
  expect(await recordLocalChange(db, 'wish', id, { label: 'Bike 3' }, NOW)).toBe(0);
  const bare = makeTestDb();
  expect(await recordLocalChange(bare.db, 'wish', 1, { label: 'x' }, NOW)).toBe(0);
});

test('HLCs keep rising across calls with a clock that stands still', async () => {
  const { db } = await householdDb({ types: ['wish'] });
  const id = await addTestWish(db);
  await recordLocalChange(db, 'wish', id, { label: 'a' }, NOW);
  await recordLocalChange(db, 'wish', id, { label: 'b' }, NOW);
  const h = (await outbox(db)).map((r) => JSON.parse(r.record).hlc);
  expect(compareHlc(h[0], h[1])).toBeLessThan(0);
});

test('fields outside the allowlist stay local; created sends the row plus _created; deleted needs a link', async () => {
  const { db } = await householdDb({ types: ['wish'] });
  const id = await addTestWish(db);
  expect(await recordLocalChange(db, 'wish', id, { decideAfter: '2026-11-01' }, NOW)).toBe(0);
  expect(await recordLocalChange(db, 'wish', id, 'deleted', NOW)).toBe(0); // never shared
  const n = await recordLocalChange(db, 'wish', id, 'created', NOW);
  const fields = (await outbox(db)).map((r) => JSON.parse(r.record).field);
  expect(fields).toContain('_created');
  expect(fields).toContain('label');
  expect(fields).not.toContain('transactionId');
  expect(fields).not.toContain('decideAfter');
  expect(fields).toHaveLength(n);
  expect(await recordLocalChange(db, 'wish', id, 'deleted', NOW)).toBe(1);
  expect(await db.all(sql`select deleted_hlc from share_links`)).toEqual([{ deleted_hlc: expect.any(String) }]);
});

test('Review Focus 3: a forbidden field in a change throws and writes nothing, naming the field and never the value', async () => {
  const { db } = await householdDb({ types: ['purchase'] });
  await expect(recordLocalChange(db, 'purchase', 1, { merchant: 'Lidl', transactionId: 5 }, NOW)).rejects.toThrow(/transactionId/);
  await expect(recordLocalChange(db, 'purchase', 1, { merchant: 'Lidl', merchantKey: 'iban:NL91ABNA0417164300' }, NOW)).rejects.toThrow(/merchantKey/);
  expect(await outbox(db)).toHaveLength(0);
  let msg = '';
  try { assertShareable('purchase', { merchantKey: 'iban:NL91ABNA0417164300' }); } catch (e) { msg = String(e); }
  expect(msg).toMatch(/merchantKey/);
  expect(msg).not.toMatch(/NL91/);
});

test('with foreign keys off (as on the phone) a write still lands', async () => {
  const { db, raw } = await householdDb({ types: ['wish'] });
  raw.pragma('foreign_keys = OFF');
  const id = await addTestWish(db);
  await recordLocalChange(db, 'wish', id, 'created', NOW);
  expect(await recordLocalChange(db, 'wish', id, { label: 'x' }, NOW)).toBe(1);
});
