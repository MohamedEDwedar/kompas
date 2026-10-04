import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { goals, shareOutbox } from '@/data/schema';
import { saveGoal } from '@/data/repos/planWrite';
import { upsertAccountsForConnection, insertConnection } from '@/data/repos/bankConnections';
import { savedCentsOf } from '@/data/repos/goals';
import { createHouseholdRow, setSharedType } from '../repo';
import { goalAdapter } from '../adapters/goal';
import { NOW, outbox } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async () => undefined }) }));

async function shared() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: NOW });
  await setSharedType(t.db, 'goal', true);
  return t.db;
}
const fields = async (db: Awaited<ReturnType<typeof shared>>) => (await outbox(db)).map((r) => JSON.parse(r.record).field as string);
const input = { label: 'Holiday', targetCents: 90000, monthlyContributionCents: 5000, deadline: '2027-06-01', manualBalanceCents: 1000 };

test('saveGoal records the shareable fields and never the account link or buffer flag', async () => {
  const db = await shared();
  const id = await saveGoal(db, { ...input, savingsAccountId: null });
  expect(new Set(await fields(db))).toEqual(new Set(['_created', 'label', 'targetCents', 'monthlyContributionCents', 'deadline', 'manualBalanceCents', 'active']));
  await db.delete(shareOutbox);
  await saveGoal(db, { ...input, id, label: 'Trip' });
  const f = await fields(db);
  expect(f).toContain('label');
  expect(f.some((x) => x === 'savingsAccountId' || x === 'isBuffer')).toBe(false);
  expect((await db.select().from(goals).where(eq(goals.id, id)))[0].updatedAt).toBeTruthy();
});

test('bank link and buffer code make no record', async () => {
  const db = await shared();
  await db.insert(goals).values({ label: 'Buffer', targetCents: 300000, monthlyContributionCents: 25000, manualBalanceCents: 0, isBuffer: 1, active: 1 });
  await db.delete(shareOutbox);
  const conn = await insertConnection(db, { aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-03-12', sessionIdRef: 's' });
  await upsertAccountsForConnection(db, conn, [{ externalId: 'u1', iban: 'NL00ABNA0000001234', name: 'ABN AMRO spaar', accountKind: 'savings' }]);
  expect((await db.select().from(goals))[0].savingsAccountId).not.toBeNull();
  expect(await outbox(db)).toHaveLength(0);
});

test('a received goal has no account link, is not the buffer and its saved amount is the shared balance; no outbox row', async () => {
  const db = await shared();
  const ctx = { author: 'p', now: NOW };
  const r = await goalAdapter.apply(db, 'abc123', { ...input, savingsAccountId: 9, isBuffer: 1 }, ctx);
  const g = (await db.select().from(goals).where(eq(goals.id, r.localId)))[0];
  expect(g).toMatchObject({ savingsAccountId: null, isBuffer: 0, shareId: 'abc123', label: 'Holiday' });
  expect(savedCentsOf({ isBuffer: g.isBuffer, manualBalanceCents: g.manualBalanceCents, accountConnectionId: null, accountBalanceCents: null })).toBe(1000);
  await goalAdapter.apply(db, 'abc123', { manualBalanceCents: 4000 }, ctx);
  expect((await db.select().from(goals)).length).toBe(1);
  expect((await db.select().from(goals))[0].manualBalanceCents).toBe(4000);
  await goalAdapter.remove(db, r.localId, ctx);
  expect((await db.select().from(goals))[0].active).toBe(0);
  expect(await outbox(db)).toHaveLength(0);
});

test('a private goal sends nothing', async () => {
  const db = await shared();
  const id = await saveGoal(db, input);
  await db.delete(shareOutbox);
  await db.update(goals).set({ private: 1 }).where(eq(goals.id, id));
  await saveGoal(db, { ...input, id, label: 'Secret' });
  expect(await outbox(db)).toHaveLength(0);
});
