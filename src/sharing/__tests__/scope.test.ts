// src/sharing/__tests__/scope.test.ts
import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, commitments, shareHousehold, shareSplits, transactions, categories, shareMembers } from '@/data/schema';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { householdOn, scopeSql } from '../scope';

async function setup() {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const [{ id: acc }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', createdAt: 't' }).returning({ id: accounts.id });
  const [{ id: wonen }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen'));
  const [{ id: rent }] = await db.insert(commitments).values({ label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 24, categoryId: wonen, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  const tx = (id: number, date: string, commitmentId: number | null) =>
    db.insert(transactions).values({ id, accountId: acc, bookingDate: date, amountCents: -1000, descriptionRaw: 'x', merchantKey: `name:${id}`, commitmentId, source: 'camt', dedupeHash: `h${id}`, createdAt: 't' });
  await tx(1, '2026-03-24', rent); // before the split began
  await tx(2, '2026-06-24', rent); // inside the live window
  await tx(3, '2026-06-25', null);
  return { db, raw, rent, tx };
}
const ids = async (db: Awaited<ReturnType<typeof setup>>['db'], scope: Parameters<typeof scopeSql>[0]) =>
  ((await db.values<[number]>(sql`select t.id from transactions t where 1 = 1 ${scopeSql(scope)} order by t.id`)) as unknown as [number][]).map((r) => r[0]);

test('without a household nothing is shared and the filter is off', async () => {
  const { db } = await setup();
  expect(await householdOn(db)).toBe(false);
  expect(await ids(db, 'all')).toEqual([1, 2, 3]);
  expect(await ids(db, 'shared')).toEqual([]);
  expect(await ids(db, 'mine')).toEqual([1, 2, 3]);
});

test('a debit is shared from the day its fixed cost was split; a split window that ended leaves later debits mine', async () => {
  const { db, rent } = await setup();
  await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'me', mode: 'equal', since: '2026-05-01', cadence: 'monthly', dueDay: 24, categoryKey: 'wonen' });
  expect(await ids(db, 'shared')).toEqual([2]);
  expect(await ids(db, 'mine')).toEqual([1, 3]);
  await db.update(shareSplits).set({ until: '2026-06-01' });
  expect(await ids(db, 'shared')).toEqual([]);
  expect(await ids(db, 'mine')).toEqual([1, 2, 3]);
});

test('the debit of a split purchase is shared', async () => {
  const { db, raw } = await setup();
  raw.exec(`insert into purchases (id, origin, source, merchant, merchant_key, total_cents, purchased_at, status, transaction_id, created_at) values (50, 'own', 'manual', 'Bol', 'name:bol', 1000, '2026-06-25', 'matched', 3, 't')`);
  await db.insert(shareSplits).values({ kind: 'purchase', attachedId: 50, label: 'Bol', amountCents: 1000, payerId: 'me', mode: 'equal' });
  expect(await ids(db, 'shared')).toEqual([3]);
});

test('C8: a debit is shared through its receipt too, and one with neither stays mine', async () => {
  const { db, raw, tx } = await setup();
  await tx(4, '2026-06-26', null);
  raw.exec(`insert into receipts (id, source, merchant, purchased_at, total_cents, status, transaction_id, created_at) values (9, 'photo', 'Bol', '2026-06-23', 1000, 'confirmed', 3, 't'), (10, 'photo', 'Bol', '2026-06-23', 1000, 'confirmed', null, 't')`);
  raw.exec(`insert into purchases (id, origin, source, merchant, merchant_key, total_cents, purchased_at, status, receipt_id, created_at) values (50, 'own', 'manual', 'Bol', 'name:bol', 1000, '2026-06-23', 'matched', 9, 't'), (51, 'own', 'manual', 'Bol', 'name:bol', 1000, '2026-06-23', 'matched', 10, 't')`);
  for (const attachedId of [50, 51]) await db.insert(shareSplits).values({ kind: 'purchase', attachedId, label: 'Bol', amountCents: 1000, payerId: 'me', mode: 'equal' });
  expect(await ids(db, 'shared')).toEqual([3]);
  expect(await ids(db, 'mine')).toEqual([1, 2, 4]); // 51 has no debit yet: that must not empty Mine
});

test('C8: a purchase that is no longer shared, or that came back in full, is mine again; one that came back in part is shared', async () => {
  const { db, raw, tx } = await setup();
  await tx(4, '2026-06-26', null);
  await tx(5, '2026-06-27', null);
  const split = (kind: 'purchase' | 'correction', attachedId: number, amountCents: number, shares: Record<string, number>) =>
    db.insert(shareSplits).values({ kind, attachedId, label: 'Bol', amountCents, payerId: 'me', mode: 'equal', since: '2026-06-28', sharesJson: JSON.stringify(shares) });
  for (const [id, row] of [[50, 3], [51, 4], [52, 5]]) {
    raw.exec(`insert into purchases (id, origin, source, merchant, merchant_key, total_cents, purchased_at, status, transaction_id, created_at) values (${id}, 'own', 'manual', 'Bol', 'name:bol', 1000, '2026-06-25', 'matched', ${row}, 't')`);
    await split('purchase', id, 1000, { me: 500, sara: 500 });
  }
  expect(await ids(db, 'shared')).toEqual([3, 4, 5]);
  await split('correction', 50, 0, { me: 500, sara: -500 });
  await split('correction', 51, -1000, { me: -500, sara: -500 });
  await split('correction', 52, -400, { me: -200, sara: -200 });
  expect(await ids(db, 'shared')).toEqual([5]);
  expect(await ids(db, 'mine')).toEqual([1, 2, 3, 4]);
});

test('the filter is on once this phone is in a household', async () => {
  const { db } = await setup();
  await db.insert(shareHousehold).values({ id: 'h', name: 'Home', myMemberId: 'me', createdAt: 't' });
  expect(await householdOn(db)).toBe(true);
});

// A fixed cost split since 1 January and paid by 'p', who was removed at 'removedAt'.
async function paidBy(removedAt: string, until: string | null = null) {
  const t = await setup();
  await t.db.insert(shareMembers).values({ id: 'p', name: 'Sam', color: 'c', publicKey: 'k', joinedAt: '2026-01-01T00:00:00.000Z', removedAt });
  await t.db.insert(shareSplits).values({ kind: 'commitment', attachedId: t.rent, label: 'Huur', amountCents: 100000, payerId: 'p', mode: 'equal', since: '2026-01-01', until, cadence: 'monthly', dueDay: 24, categoryKey: 'wonen' });
  return t;
}

test('a removed payer ends the split that day: a debit before it is shared, on it and after it mine', async () => {
  const { db, rent, tx } = await paidBy('2026-06-24T10:00:00.000Z');
  await tx(4, '2026-06-23', rent);
  await tx(5, '2026-06-25', rent);
  expect(await ids(db, 'shared')).toEqual([1, 4]); // 2 is on the removal day, 5 after it
  expect(await ids(db, 'mine')).toEqual([2, 3, 5]);
});

test('a split that stopped before its payer was removed ends on until', async () => {
  const { db } = await paidBy('2026-06-25T10:00:00.000Z', '2026-06-01');
  expect(await ids(db, 'shared')).toEqual([1]);
});

test('a payer with no member row, or still in the household, leaves the split live', async () => {
  const { db, rent } = await setup();
  await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'gone', mode: 'equal', since: '2026-01-01' });
  expect(await ids(db, 'shared')).toEqual([1, 2]);
  await db.insert(shareMembers).values({ id: 'gone', name: 'Sam', color: 'c', publicKey: 'k', joinedAt: '2026-01-01T00:00:00.000Z' });
  expect(await ids(db, 'shared')).toEqual([1, 2]);
});

// Around midnight in winter, in summer and on both clock changes of 2026 (29 March and 25 October, 01:00 UTC).
test.each([
  '2026-01-10T23:30:00.000Z', '2026-03-28T22:30:00.000Z', '2026-03-28T23:30:00.000Z', '2026-03-29T22:30:00.000Z',
  '2026-06-23T21:59:59.999Z', '2026-06-23T22:00:00.000Z', '2026-10-24T22:30:00.000Z', '2026-10-25T22:30:00.000Z', '2026-10-25T23:00:00.000Z',
])('the removal day of %s is the Amsterdam day', async (removedAt) => {
  const { db, rent, tx } = await paidBy(removedAt);
  const day = amsterdamDay(new Date(removedAt));
  await tx(10, addDays(day, -1), rent);
  await tx(11, day, rent);
  const shared = await ids(db, 'shared');
  expect(shared).toContain(10);
  expect(shared).not.toContain(11);
});
