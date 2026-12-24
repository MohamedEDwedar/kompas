// src/data/repos/__tests__/money.test.ts
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { makeTestDb } from '@/data/__tests__/testDb';
import { incomeSources, liabilities, receipts, shareSplits } from '@/data/schema';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { addPurchase, deleteLiability } from '../liabilities';
import { categoryOutMany, categoryTotals, explainFigures, firstBooking, moneyTotals } from '../money';
import { bookReceiptSpend } from '../receipts';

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

// One row on top of the fixture per rule behind the figures, so that dropping the rule changes a number here.
const SAVINGS = 'NL00SAVE0000000002';
const BASE = { inCents: 300000, outFixedCents: 100000, outVariableCents: 7000, savedCents: 20000 };
async function ledger() {
  const { db } = makeTestDb();
  const seeded = await seedMoney(db);
  const figures = async () => {
    const { inCents, outFixedCents, outVariableCents, savedCents } = (await moneyTotals(db, resolvePeriod(THIS_PERIOD, env))).now;
    return { inCents, outFixedCents, outVariableCents, savedCents };
  };
  return { db, figures, ...seeded };
}

test.each([
  ['a categorised', 'boodschappen'],
  ['an uncategorised', undefined],
])('%s debit to own savings is Saved, not Out', async (_name, category) => {
  const { figures, tx } = await ledger();
  await tx('2026-09-09', -2500, 'iban:savings', { category, iban: SAVINGS });
  expect(await figures()).toEqual({ ...BASE, savedCents: 22500 });
});

test('a credit of an income source is In whatever its category, and does not lower Out', async () => {
  const { db, figures, tx } = await ledger();
  const [{ id: incomeSourceId }] = await db.select({ id: incomeSources.id }).from(incomeSources);
  await tx('2026-09-09', 2500, 'name:werkgever', { category: 'boodschappen', incomeSourceId });
  expect(await figures()).toEqual({ ...BASE, inCents: 302500 });
});

test('a credit in an income category is In without an income source', async () => {
  const { figures, tx } = await ledger();
  await tx('2026-09-09', 2500, 'name:bonus', { category: 'inkomen' });
  expect(await figures()).toEqual({ ...BASE, inCents: 302500 });
});

test('a debit of a fixed cost is fixed Out even in a variable category', async () => {
  const { figures, tx, rent } = await ledger();
  await tx('2026-09-09', -2500, 'name:huur', { category: 'boodschappen', commitmentId: rent });
  expect(await figures()).toEqual({ ...BASE, outFixedCents: 102500 });
});

test('a debit in a fixed category is fixed Out without a fixed cost', async () => {
  const { figures, tx } = await ledger();
  await tx('2026-09-09', -2500, 'name:stroom', { category: 'energie' });
  expect(await figures()).toEqual({ ...BASE, outFixedCents: 102500 });
});

test('money coming back from own savings changes neither Saved, In nor Out', async () => {
  const { figures, tx } = await ledger();
  await tx('2026-09-09', 2500, 'iban:savings', { iban: SAVINGS });
  expect(await figures()).toEqual(BASE);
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

test('explainFigures: the figures moneyTotals gives, and parts under the same fixed / variable rule, in every scope', async () => {
  const { db, tx, rent } = await ledger();
  await tx('2026-09-08', -2500, 'name:ah', { category: 'boodschappen', commitmentId: rent });
  await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'me', mode: 'equal', since: '2026-01-01' });
  const p = resolvePeriod(THIS_PERIOD, env);
  for (const scope of ['all', 'mine', 'shared'] as const) {
    const { figures, parts } = await explainFigures(db, p, scope);
    expect(figures).toEqual((await moneyTotals(db, p, scope)).now);
    const sum = (fixed: boolean) => parts.filter((x) => x.fixed === fixed).reduce((a, x) => a + x.cents, 0);
    expect([sum(true), sum(false)]).toEqual([figures.outFixedCents, figures.outVariableCents]);
  }
  expect((await explainFigures(db, p)).parts.map((x) => [x.key, x.fixed, x.cents])).toEqual([['wonen', true, 100000], ['boodschappen', false, 4000], ['uiteten', false, 3000], ['boodschappen', true, 2500]]);
});

test('a pay-later order is not Out, its instalments are: added by hand, from its mail, and after its provider is deleted', async () => {
  const { db, figures, tx, cat } = await ledger();
  // bol.com, 103.00 in 3 parts with Klarna: the first part of 34.33 left the account this period.
  await addPurchase(db, { provider: 'klarna', merchant: 'bol.com', amountCents: 10300, plan: 'in_3', categoryId: cat.kleding, firstDue: '2026-09-11', date: '2026-09-11' });
  await tx('2026-09-11', -3433, 'name:klarna', { category: 'openstaand' });
  const p = resolvePeriod(THIS_PERIOD, env);
  const want = { ...BASE, outFixedCents: 103433 };
  expect(await figures()).toEqual(want);
  const rows = await categoryTotals(db, p);
  expect(rows.map((r) => [r.key, r.cents])).toEqual([['wonen', 100000], ['boodschappen', 4000], ['openstaand', 3433], ['uiteten', 3000]]);
  expect((await explainFigures(db, p)).figures.outCents).toBe(110433);
  expect(await categoryOutMany(db, [p.window], 'kleding')).toEqual([0]);
  // The same for an order its mail recorded.
  const [r] = await db.insert(receipts).values({ source: 'mail', merchant: 'Zalando', purchasedAt: '2026-09-10', totalCents: 6000, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
  await bookReceiptSpend(db, r.id, cat.kleding, new Date('2026-09-10T12:00:00Z'));
  expect(await figures()).toEqual(want);
  const [l] = await db.select({ id: liabilities.id }).from(liabilities);
  await deleteLiability(db, l.id);
  expect(await figures()).toEqual(want);
});

test('an order older than the bank history opens no empty period', async () => {
  const { db, cat } = await ledger();
  await addPurchase(db, { provider: 'klarna', merchant: 'bol.com', amountCents: 10300, plan: 'in_3', categoryId: cat.kleding, firstDue: '2026-05-11', date: '2026-04-11' });
  expect(await firstBooking(db)).toBe('2026-07-24');
});

test('a refund in the Refund category lowers Out, not raises In, and a debit under it is Out', async () => {
  const { db, figures, tx } = await ledger();
  const p = resolvePeriod(THIS_PERIOD, env);
  await tx('2026-09-09', 8000, 'name:zalando', { category: 'terugbetaling' });
  expect(await figures()).toEqual({ ...BASE, outVariableCents: -1000 });
  const rows = await categoryTotals(db, p);
  expect(rows.at(-1)).toEqual({ key: 'terugbetaling', label: 'Terugbetaling', kind: 'variable', cents: -8000, beforeCents: 0, deltaCents: -8000 });
  expect(rows.reduce((a, r) => a + r.cents, 0)).toBe(99000);
  expect(await categoryOutMany(db, [p.window], 'terugbetaling')).toEqual([-8000]);
  expect((await explainFigures(db, p)).parts.at(-1)).toEqual({ key: 'terugbetaling', label: 'Terugbetaling', fixed: false, cents: -8000 });
  await tx('2026-09-10', -4500, 'name:zalando', { category: 'terugbetaling' });
  expect(await figures()).toEqual({ ...BASE, outVariableCents: 3500 });
});
