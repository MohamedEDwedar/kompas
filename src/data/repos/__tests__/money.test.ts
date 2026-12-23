// src/data/repos/__tests__/money.test.ts
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareSplits } from '@/data/schema';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { categoryTotals, firstBooking, moneyTotals } from '../money';

const env = { payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' };

test('In, Out (fixed and variable apart) and Kept; a refund lowers Out; own transfers and savings are not Out', async () => {
  const { db } = makeTestDb();
  await seedMoney(db);
  const t = await moneyTotals(db, resolvePeriod(THIS_PERIOD, env));
  expect(t.now).toEqual({ inCents: 300000, outFixedCents: 100000, outVariableCents: 7000, outCents: 107000, keptCents: 193000, savedCents: 20000 });
  // 5000 + 3000 − 1000 refund = 7000 variable
});

test('money in that nobody has sorted is not a refund; an unsorted debit is variable Out, under Other', async () => {
  const { db } = makeTestDb();
  const { tx } = await seedMoney(db);
  const p = resolvePeriod(THIS_PERIOD, env);
  await tx('2026-09-05', 4000, 'name:tikkie');
  expect((await moneyTotals(db, p)).now).toMatchObject({ inCents: 300000, outVariableCents: 7000, outCents: 107000, keptCents: 193000 });
  await tx('2026-09-06', -700, 'name:onbekend');
  await tx('2026-09-07', -300, 'name:diversen', { category: 'overig' });
  expect((await moneyTotals(db, p)).now.outVariableCents).toBe(8000);
  expect((await categoryTotals(db, p)).filter((r) => r.key === 'overig')).toEqual([{ key: 'overig', label: 'Overig', kind: 'variable', cents: 1000, beforeCents: 0, deltaCents: 1000 }]);
});

test('the previous period is compared on the same days only while the period is open', async () => {
  const { db } = makeTestDb();
  await seedMoney(db);
  const open = await moneyTotals(db, resolvePeriod(THIS_PERIOD, env));
  expect(open.before).toMatchObject({ inCents: 300000, outFixedCents: 100000, outVariableCents: 3000 }); // the 9000 of 20 Aug is outside the 21 days
  const closed = await moneyTotals(db, resolvePeriod({ kind: 'cycle', offset: -1 }, env));
  expect(closed.now).toMatchObject({ outVariableCents: 12000 }); // 3000 + 9000, the whole previous period
});

test('by category sums to Out, each with its previous figure and delta', async () => {
  const { db } = makeTestDb();
  await seedMoney(db);
  const p = resolvePeriod(THIS_PERIOD, env);
  const rows = await categoryTotals(db, p);
  expect(rows.map((r) => [r.key, r.kind, r.cents, r.beforeCents, r.deltaCents])).toEqual([
    ['wonen', 'fixed', 100000, 100000, 0],
    ['boodschappen', 'variable', 4000, 3000, 1000],
    ['uiteten', 'variable', 3000, 0, 3000],
  ]);
  expect(rows.reduce((a, r) => a + r.cents, 0)).toBe((await moneyTotals(db, p)).now.outCents);
});

test('in every scope the categories sum to Out, and Mine + Shared = All', async () => {
  const { db } = makeTestDb();
  const { rent, tx } = await seedMoney(db);
  await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'me', mode: 'equal', since: '2026-08-01', cadence: 'monthly', dueDay: 24, categoryKey: 'wonen' });
  await tx('2026-09-08', -700, 'name:onbekend');
  const p = resolvePeriod(THIS_PERIOD, env);
  const out: Record<string, { now: number; before: number }> = {};
  for (const scope of ['all', 'mine', 'shared'] as const) {
    const t = await moneyTotals(db, p, scope);
    const rows = await categoryTotals(db, p, scope);
    expect(rows.reduce((a, r) => a + r.cents, 0)).toBe(t.now.outCents);
    expect(rows.reduce((a, r) => a + r.beforeCents, 0)).toBe(t.before.outCents);
    out[scope] = { now: t.now.outCents, before: t.before.outCents };
  }
  expect(out).toEqual({ all: { now: 107700, before: 103000 }, mine: { now: 7700, before: 103000 }, shared: { now: 100000, before: 0 } });
});

test('an empty ledger is all zeros, never NaN', async () => {
  const { db } = makeTestDb();
  const t = await moneyTotals(db, resolvePeriod(THIS_PERIOD, { ...env, firstBooking: null }));
  const zero = { inCents: 0, outFixedCents: 0, outVariableCents: 0, outCents: 0, keptCents: 0, savedCents: 0 };
  expect(t).toEqual({ now: zero, before: zero });
  expect(await categoryTotals(db, resolvePeriod(THIS_PERIOD, env))).toEqual([]);
});

test('the first booking is the earliest booking date, null on an empty ledger', async () => {
  const { db } = makeTestDb();
  expect(await firstBooking(db)).toBeNull();
  await seedMoney(db);
  expect(await firstBooking(db)).toBe('2026-07-24');
});
