// src/sharing/__tests__/scope.test.ts
import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, commitments, shareHousehold, shareSplits, transactions, categories } from '@/data/schema';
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

test('the filter is on once this phone is in a household', async () => {
  const { db } = await setup();
  await db.insert(shareHousehold).values({ id: 'h', name: 'Home', myMemberId: 'me', createdAt: 't' });
  expect(await householdOn(db)).toBe(true);
});
