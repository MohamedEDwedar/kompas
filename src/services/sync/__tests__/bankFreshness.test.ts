import { eq, like } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { alerts, bankConnections } from '@/data/schema';
import { deleteConnection } from '@/data/repos/bankConnections';
import { loadToday } from '@/hooks/useToday';
import { completeConnect, startConnect } from '@/integrations/bank/connect';
import { BankAuthError, BankNetworkError, type BankAggregator } from '@/integrations/bank/types';
import { fixtureAggregator } from '@/test-utils/bankFixtures';
import { createOrchestrator } from '../SyncOrchestrator';

const mockSecrets = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async (k: string) => mockSecrets.get(k) ?? null, set: async (k: string, v: string) => { mockSecrets.set(k, v); }, delete: async (k: string) => { mockSecrets.delete(k); } }) }));

// C10 final review: with a bank connected, "updated 14:02" and the stale alert speak of the bank data, not of the run.
// The demo's banks are ABN AMRO (1, with two accounts) and bunq (2, with one).
const now = new Date('2026-09-23T12:00:00+02:00');
const TEN_DAYS_AGO = '2026-09-13T10:00:00.000Z';

async function setup(banks: 1 | 2) {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  await db.delete(alerts);
  await db.update(bankConnections).set({ validUntil: '2027-03-12', lastSync: TEN_DAYS_AGO });
  if (banks === 1) await deleteConnection(db, 2);
  const sync = (bank: BankAggregator | null) => createOrchestrator({
    db, now: () => now, bankAggregator: async () => bank, invalidate: () => {},
    steps: { rolloverCyclesIfNeeded: async () => undefined, postProcess: async () => undefined, maybeBackup: async () => undefined },
  }).runSync('open');
  const line = async () => (await loadToday(db, { now, lang: 'en', demo: false, state: null })).sync;
  const stale = async () => (await db.select().from(alerts).where(like(alerts.dedupeKey, 'stale_data:%'))).map((a) => [a.dedupeKey, JSON.parse(a.payloadJson).days]);
  return { db, sync, line, stale };
}
const agg = () => fixtureAggregator().agg;
const TEN_DAYS_OLD = { state: 'stale', text: 'not updated for 10 days' };

test('A: one bank that refuses the session is not "updated", on the next runs either', async () => {
  const t = await setup(1);
  await t.sync({ ...agg(), transactions: async () => { throw new BankAuthError('unauthorized'); } });
  await t.sync(agg()); // the refused connection is skipped now, and every other step went through
  expect(await t.line()).toEqual(TEN_DAYS_OLD);
  expect(await t.stale()).toEqual([['stale_data:2026-09-13', 10]]);
});

test('B: a restore without the bank application is not "updated"', async () => {
  const t = await setup(2);
  await t.sync(null);
  expect(await t.line()).toEqual(TEN_DAYS_OLD);
  expect(await t.stale()).toEqual([['stale_data:2026-09-13', 10]]);
});

test('C: of two banks the one failing for ten days counts', async () => {
  const t = await setup(2);
  const ok = agg();
  const failing = (await t.db.query.accounts.findMany()).filter((a) => a.connectionId === 2).map((a) => a.externalId);
  await t.sync({ ...ok, transactions: async (id, from, key) => { if (failing.includes(id)) throw new BankNetworkError('down'); return ok.transactions(id, from, key); } });
  expect((await t.db.select().from(bankConnections).where(eq(bankConnections.id, 1)))[0].lastSync).toBe(now.toISOString());
  expect(await t.line()).toEqual(TEN_DAYS_OLD);
  expect(await t.stale()).toEqual([['stale_data:2026-09-13', 10]]);
});

test('both banks answered: updated; a bank never synced yet does not hide the other', async () => {
  const t = await setup(2);
  await t.sync(agg());
  expect(await t.line()).toEqual({ state: 'ok', text: 'updated 12:00' });
  await t.db.update(bankConnections).set({ lastSync: null }).where(eq(bankConnections.id, 2));
  expect((await t.line()).state).toBe('ok');
  await t.db.update(bankConnections).set({ lastSync: null });
  expect((await t.line()).state).toBe('never');
  expect(await t.stale()).toEqual([]);
});

test('without a bank the run counts, as before', async () => {
  const t = await setup(1);
  await deleteConnection(t.db, 1);
  await t.sync(null);
  expect((await t.line()).state).toBe('ok');
});

test('after a restore the bank is added again instead of renewed: one connection, and updated after its sync', async () => {
  const t = await setup(1);
  await t.sync(null); // restored: no application yet
  expect(await t.line()).toEqual(TEN_DAYS_OLD);
  const accs = (await t.db.query.accounts.findMany()).filter((a) => a.connectionId === 1);
  const bank: BankAggregator = { ...agg(), completeConsent: async () => ({ sessionId: 's', validUntil: '2027-03-12', accounts: accs.map((a, n) => ({ ref: `new-${n}`, iban: a.iban, name: a.name, currency: 'EUR', kind: 'current' as const })) }) };
  const { state } = await startConnect(t.db, bank, { name: 'ABN AMRO', country: 'NL' }, now);
  const { connectionId } = await completeConnect(t.db, bank, `kompas://bank/callback?code=a&state=${state}`);
  await t.sync(bank);
  expect((await t.db.select().from(bankConnections)).map((c) => [c.id, c.lastSync])).toEqual([[connectionId, now.toISOString()]]);
  expect(await t.line()).toEqual({ state: 'ok', text: 'updated 12:00' });
});
