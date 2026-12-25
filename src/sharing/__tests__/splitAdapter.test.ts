import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareSplits } from '@/data/schema';
import { createHouseholdRow, addMember } from '../repo';
import { MissingMemberError, splitAdapter } from '../adapters/split';
import { NOW } from '../testHelpers';

const A = 'a'.repeat(32), B = 'b'.repeat(32);
const ctx = { author: A, createdBy: A, changedBy: [A], now: NOW }; // A paid and wrote everything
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
  await splitAdapter.apply(db, 's2', { ...lidl, amountCents: 1001, payerId: B, shares: { [A]: 500, [B]: 501 } }, { ...ctx, createdBy: B, changedBy: [B] });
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

test('SEC3: a day that is not a real calendar day, or lies outside 2000-01-01..today+1y, is rejected for since, until and a purchase day', async () => {
  const db = await db2();
  for (const since of ['0001-01-01', '2026-02-31', '2026-99-99', '1999-12-31', '2027-10-06']) {
    await expect(splitAdapter.apply(db, 's1', { ...rent, since }, ctx)).rejects.toThrow('split: since');
  }
  await expect(splitAdapter.apply(db, 's1', { ...rent, until: '2099-01-01' }, ctx)).rejects.toThrow('split: until');
  await expect(splitAdapter.apply(db, 's3', { ...lidl, since: '0001-01-01' }, ctx)).rejects.toThrow('split: since');
  expect(await rows(db)).toEqual([]);
  await splitAdapter.apply(db, 's1', { ...rent, since: '2000-01-01' }, ctx); // the edges are in
  await splitAdapter.apply(db, 's5', { ...rent, since: '2026-10-01', until: '2027-10-04' }, ctx);
  expect(await rows(db)).toHaveLength(2);
});

test('SEC1: a label that is (or carries) an IBAN never reaches the household: it becomes a neutral one', async () => {
  const db = await db2();
  await splitAdapter.apply(db, 's1', { ...rent, label: 'iban:NL91ABNA0417164300' }, ctx);
  await splitAdapter.apply(db, 's2', { ...lidl, label: 'Pay NL91ABNA0417164300 now' }, ctx);
  await splitAdapter.apply(db, 's3', { ...lidl, purchaseShareId: 'e'.repeat(32), label: 'Albert Heijn' }, ctx);
  expect((await rows(db)).map((r) => r.label)).toEqual(['Payment', 'Payment', 'Albert Heijn']);
});

describe('COR4/SEC2: who may write a split', () => {
  test('a split made in someone else name as payer is rejected', async () => {
    const db = await db2();
    await expect(splitAdapter.apply(db, 's1', rent, { ...ctx, createdBy: B, changedBy: [B] })).rejects.toThrow('split: author');
    await expect(splitAdapter.apply(db, 's1', rent, { ...ctx, createdBy: undefined })).rejects.toThrow('split: author');
    expect(await rows(db)).toEqual([]);
  });
  test('only the payer edits it, and an edit never changes the payer', async () => {
    const db = await db2();
    await splitAdapter.apply(db, 's1', rent, ctx);
    await expect(splitAdapter.apply(db, 's1', { amountCents: 1 }, { ...ctx, changedBy: [B] })).rejects.toThrow('split: author');
    await expect(splitAdapter.apply(db, 's1', { payerId: B }, ctx)).rejects.toThrow('split: author');
    expect((await rows(db))[0]).toMatchObject({ amountCents: 120000, payerId: A });
  });
  test('only the payer deletes it', async () => {
    const db = await db2();
    const { localId } = await splitAdapter.apply(db, 's1', rent, ctx);
    await expect(splitAdapter.remove(db, localId, { ...ctx, changedBy: [B] })).rejects.toThrow('split: author');
    expect(await rows(db)).toHaveLength(1);
    await splitAdapter.remove(db, localId, ctx);
    expect(await rows(db)).toEqual([]);
  });
});

test('COR6: a split that names a member not known yet is a MissingMemberError (parked by the caller), not a plain failure', async () => {
  const db = await db2();
  await expect(splitAdapter.apply(db, 's1', { ...rent, payerId: 'c'.repeat(32) }, { ...ctx, createdBy: 'c'.repeat(32), changedBy: ['c'.repeat(32)] })).rejects.toBeInstanceOf(MissingMemberError);
  await expect(splitAdapter.apply(db, 's2', { ...lidl, shares: { [A]: 500, ['c'.repeat(32)]: 500 } }, ctx)).rejects.toBeInstanceOf(MissingMemberError);
});

describe('C8: the category of a purchase', () => {
  test('it is stored, so the budget of the member who did not pay can count it, and an edit that does not name it keeps it', async () => {
    const db = await db2();
    await splitAdapter.apply(db, 's1', { ...lidl, categoryKey: 'boodschappen' }, ctx);
    expect((await rows(db))[0].categoryKey).toBe('boodschappen');
    await splitAdapter.apply(db, 's1', { amountCents: 600, shares: { [A]: 300, [B]: 300 } }, ctx);
    expect((await rows(db))[0]).toMatchObject({ amountCents: 600, categoryKey: 'boodschappen' });
    expect(await splitAdapter.read(db, (await rows(db))[0].id)).toMatchObject({ categoryKey: 'boodschappen' });
  });
  test('a phone on an older version sends none: it stays empty', async () => {
    const db = await db2();
    await splitAdapter.apply(db, 's1', lidl, ctx);
    await splitAdapter.apply(db, 's2', { ...lidl, purchaseShareId: 'e'.repeat(32), categoryKey: null }, ctx);
    expect((await rows(db)).map((r) => r.categoryKey)).toEqual([null, null]);
  });
  test('one that is no short text is refused, as for a fixed cost', async () => {
    const db = await db2();
    for (const categoryKey of [7, { a: 1 }, 'x'.repeat(65)]) {
      await expect(splitAdapter.apply(db, 's1', { ...lidl, categoryKey }, ctx)).rejects.toThrow('split: category');
      await expect(splitAdapter.apply(db, 's2', { ...rent, categoryKey }, ctx)).rejects.toThrow('split: category');
    }
    expect(await rows(db)).toEqual([]);
  });
});

describe('C8: a correction of a shared purchase', () => {
  const back = { kind: 'correction', label: 'Lidl', amountCents: -400, payerId: A, mode: 'equal', shares: { [A]: -200, [B]: -200 }, purchaseShareId: 'd'.repeat(32), since: '2026-10-03', categoryKey: 'boodschappen' };
  test('money back and another division are stored as they come', async () => {
    const db = await db2();
    await splitAdapter.apply(db, 's1', back, ctx);
    await splitAdapter.apply(db, 's2', { ...back, amountCents: 0, shares: { [A]: 150, [B]: -150 } }, ctx);
    expect((await rows(db)).map((r) => [r.kind, r.amountCents, JSON.parse(r.sharesJson!), r.since])).toEqual([['correction', -400, { [A]: -200, [B]: -200 }, '2026-10-03'], ['correction', 0, { [A]: 150, [B]: -150 }, '2026-10-03']]);
  });
  test('what does not add up, corrects nothing, has no day or no purchase, or is not the payer\'s is refused', async () => {
    const db = await db2();
    const bad: Array<Record<string, unknown>> = [
      { ...back, amountCents: -401 }, { ...back, amountCents: -100_000_001, shares: { [A]: -100_000_001 } }, { ...back, amountCents: 0, shares: { [A]: 0, [B]: 0 } }, { ...back, amountCents: 0, shares: {} },
      { ...back, since: undefined }, { ...back, since: '2026-02-31' }, { ...back, purchaseShareId: null }, { ...back, amountCents: -0.5, shares: { [A]: -0.5 } },
      { ...lidl, amountCents: -1000, shares: { [A]: -500, [B]: -500 } }, { ...lidl, shares: { [A]: 1500, [B]: -500 } }, // a purchase itself is never below zero
    ];
    for (const f of bad) await expect(splitAdapter.apply(db, 's1', f, ctx)).rejects.toThrow();
    await expect(splitAdapter.apply(db, 's1', back, { ...ctx, createdBy: B, changedBy: [B] })).rejects.toThrow('split: author');
    expect(await rows(db)).toEqual([]);
  });
});
