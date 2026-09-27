import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, goals } from '@/data/schema';
import { insertConnection, upsertAccountsForConnection } from '../bankConnections';
import { listGoals } from '../goals';
import { planTotals } from '../plan';

// DECISIONS #2: the ABN AMRO savings account is in the Enable Banking consent and backs the Buffer goal;
// the manual balance is only the fallback until a bank reports one.
async function setup() {
  const { db } = makeTestDb();
  const [buffer] = await db.insert(goals).values({ label: 'Buffer', targetCents: 300000, monthlyContributionCents: 25000, manualBalanceCents: 50000, isBuffer: 1, active: 1 }).returning({ id: goals.id });
  const [laptop] = await db.insert(goals).values({ label: 'Nieuwe laptop', targetCents: 140000, monthlyContributionCents: 0, manualBalanceCents: 0, isBuffer: 0, active: 1 }).returning({ id: goals.id });
  return { db, buffer: buffer.id, laptop: laptop.id };
}

test('a connected savings account links to a Buffer goal that has no balance source yet', async () => {
  const { db, buffer, laptop } = await setup();
  const conn = await insertConnection(db, { aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-03-12', sessionIdRef: 'eb.session.1' });
  const [, spaar] = await upsertAccountsForConnection(db, conn, [
    { externalId: 'uid-1', iban: 'NL00ABNA0000001234', name: 'ABN AMRO betaal', accountKind: 'current' },
    { externalId: 'uid-2', iban: 'NL00ABNA0000005678', name: 'ABN AMRO spaar', accountKind: 'savings' },
  ]);
  const rows = await db.select({ id: goals.id, savingsAccountId: goals.savingsAccountId }).from(goals);
  expect(rows).toEqual([{ id: buffer, savingsAccountId: spaar }, { id: laptop, savingsAccountId: null }]);
});

test('a Buffer already linked to an account keeps it when another savings account connects', async () => {
  const { db, buffer } = await setup();
  const [own] = await db.insert(accounts).values({ provider: 'manual', name: 'Eigen spaar', role: 'savings', createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  await db.update(goals).set({ savingsAccountId: own.id }).where(eq(goals.id, buffer));
  const conn = await insertConnection(db, { aspspName: 'bunq', aspspCountry: 'NL', validUntil: '2027-03-12', sessionIdRef: 'eb.session.2' });
  await upsertAccountsForConnection(db, conn, [{ externalId: 'b-2', iban: 'NL00BUNQ0000005678', name: 'bunq spaar', accountKind: 'savings' }]);
  const [row] = await db.select({ savingsAccountId: goals.savingsAccountId }).from(goals).where(eq(goals.id, buffer));
  expect(row.savingsAccountId).toBe(own.id);
});

test('the Buffer reads the synced balance of its connected savings account; the manual one is the fallback', async () => {
  const { db } = await setup();
  const conn = await insertConnection(db, { aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-03-12', sessionIdRef: 'eb.session.1' });
  const [spaar] = await upsertAccountsForConnection(db, conn, [{ externalId: 'uid-2', iban: 'NL00ABNA0000005678', name: 'ABN AMRO spaar', accountKind: 'savings' }]);
  // Connected but no balance fetched yet: the manual figure stands.
  expect((await listGoals(db)).find((g) => g.isBuffer)?.savedCents).toBe(50000);
  expect((await planTotals(db)).buffer?.savedCents).toBe(50000);
  await db.update(accounts).set({ balanceCents: 96000, balanceAsOf: '2026-09-27T08:00:00.000Z' }).where(eq(accounts.id, spaar));
  const list = await listGoals(db);
  expect(list.find((g) => g.isBuffer)).toMatchObject({ savedCents: 96000, manualBalanceCents: 50000 });
  expect(list.find((g) => !g.isBuffer)?.savedCents).toBe(0); // other goals keep their own figure
  expect((await planTotals(db)).buffer?.savedCents).toBe(96000);
});

test('a Buffer linked to an account that is not bank-connected keeps its manual balance', async () => {
  const { db, buffer } = await setup();
  const [own] = await db.insert(accounts).values({ provider: 'camt', name: 'Spaar', role: 'savings', balanceCents: 12345, createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  await db.update(goals).set({ savingsAccountId: own.id }).where(eq(goals.id, buffer));
  expect((await listGoals(db)).find((g) => g.isBuffer)?.savedCents).toBe(50000);
  expect((await planTotals(db)).buffer?.savedCents).toBe(50000);
});
