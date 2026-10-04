import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareSplits } from '@/data/schema';
import { createHouseholdRow, addMember } from '../repo';
import { splitAdapter } from '../adapters/split';
import { NOW } from '../testHelpers';

const A = 'a'.repeat(32), B = 'b'.repeat(32);
const ctx = { author: A, now: NOW };
async function db2() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: A, now: NOW });
  await addMember(t.db, { id: A, name: 'Sam', color: 'brand', publicKey: 'x', joinedAt: NOW.toISOString() });
  await addMember(t.db, { id: B, name: 'Sara', color: 'vers', publicKey: 'x', joinedAt: NOW.toISOString() });
  return t.db;
}
const rent = { kind: 'commitment', label: 'Rent', amountCents: 120000, payerId: A, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' };
const lidl = { kind: 'purchase', label: 'Lidl', amountCents: 1000, payerId: A, mode: 'equal', shares: { [A]: 500, [B]: 500 }, purchaseShareId: 'd'.repeat(32) };
const rows = (db: Awaited<ReturnType<typeof db2>>) => db.select().from(shareSplits);

test('a valid commitment split is stored with attachedId null', async () => {
  const db = await db2();
  const r = await splitAdapter.apply(db, 's1', rent, ctx);
  expect(r.area).toBe('plan');
  expect((await rows(db))[0]).toMatchObject({ kind: 'commitment', attachedId: null, shareId: 's1', amountCents: 120000, since: '2026-10-01', cadence: 'monthly', dueDay: 1 });
});

test('Review Focus 2: bad records are rejected and write no row', async () => {
  const db = await db2();
  const bad: Array<Record<string, unknown>> = [
    { ...rent, kind: 'other' },
    { ...rent, mode: 'weird' },
    { ...rent, cadence: 'weekly' },
    { ...rent, amountCents: 0 },
    { ...rent, amountCents: 10.5 },
    { ...rent, amountCents: 100_000_001 },
    { ...rent, payerId: 'c'.repeat(32) },
    { ...rent, mode: 'custom', percents: { [A]: 150, [B]: -50 } },
    { ...rent, mode: 'custom', percents: { [A]: 60, [B]: 30 } },
    { ...rent, mode: 'custom', percents: { [A]: 50, zz: 50 } },
    { ...rent, mode: 'custom' },
    { ...rent, since: '1 Oct' },
    { ...rent, since: undefined },
    { ...lidl, shares: { [A]: 400, [B]: 500 } },
    { ...lidl, shares: { [A]: 1500, [B]: -500 } },
    { ...lidl, shares: { [A]: 500, zz: 500 } },
    { ...lidl, shares: undefined },
    { ...lidl, purchaseShareId: 'nope' },
  ];
  for (const f of bad) {
    await expect(splitAdapter.apply(db, 's1', f, ctx)).rejects.toThrow();
    expect(await rows(db)).toEqual([]);
  }
});

test('an edit is validated against the stored row; a label is capped', async () => {
  const db = await db2();
  await splitAdapter.apply(db, 's1', { ...rent, label: 'x'.repeat(500) }, ctx);
  expect((await rows(db))[0].label).toHaveLength(200);
  await expect(splitAdapter.apply(db, 's1', { mode: 'custom', percents: { [A]: 150, [B]: -50 } }, ctx)).rejects.toThrow();
  await splitAdapter.apply(db, 's1', { amountCents: 130000 }, ctx);
  expect((await rows(db))[0]).toMatchObject({ amountCents: 130000, mode: 'equal', cadence: 'monthly' });
  await splitAdapter.apply(db, 's1', { mode: 'custom', percents: { [A]: 70, [B]: 30 } }, ctx);
  expect(JSON.parse((await rows(db))[0].percentsJson!)).toEqual({ [A]: 70, [B]: 30 });
});

test('a purchase split carries a frozen shares map', async () => {
  const db = await db2();
  await splitAdapter.apply(db, 's2', { ...lidl, amountCents: 1001, payerId: B, shares: { [A]: 500, [B]: 501 } }, ctx);
  const [r] = await db.select().from(shareSplits).where(eq(shareSplits.shareId, 's2'));
  expect(JSON.parse(r.sharesJson!)).toEqual({ [A]: 500, [B]: 501 });
  expect(r).toMatchObject({ purchaseShareId: 'd'.repeat(32), since: null, cadence: null });
});

test('remove deletes the row; read gives only shareable fields', async () => {
  const db = await db2();
  const { localId } = await splitAdapter.apply(db, 's1', rent, ctx);
  const read = (await splitAdapter.read(db, localId))!;
  expect(Object.keys(read).sort()).toEqual(['amountCents', 'cadence', 'categoryKey', 'dueDay', 'dueMonth', 'kind', 'label', 'mode', 'payerId', 'percents', 'purchaseShareId', 'shares', 'since', 'until']);
  await splitAdapter.remove(db, localId, ctx);
  expect(await rows(db)).toEqual([]);
});

test('until: a day on or after since is stored; a bad day, or one before since, is rejected and nothing is written', async () => {
  const db = await db2();
  const { localId } = await splitAdapter.apply(db, 's1', rent, ctx);
  await splitAdapter.apply(db, 's1', { until: '2026-11-06' }, ctx);
  expect((await rows(db))[0].until).toBe('2026-11-06');
  for (const bad of ['tomorrow', '2026-13-45x', 20261106, '2020-01-01']) {
    await expect(splitAdapter.apply(db, 's1', { until: bad }, ctx)).rejects.toThrow('split: until');
  }
  expect((await rows(db))[0].until).toBe('2026-11-06');
  expect(localId).toBeGreaterThan(0);
});

test('a purchase split may carry the purchase day; a bad day is rejected', async () => {
  const db = await db2();
  await splitAdapter.apply(db, 's3', { ...lidl, since: '2026-09-12' }, ctx);
  expect((await rows(db))[0]).toMatchObject({ kind: 'purchase', since: '2026-09-12', cadence: null });
  await expect(splitAdapter.apply(db, 's4', { ...lidl, since: '12 Sep' }, ctx)).rejects.toThrow();
});
