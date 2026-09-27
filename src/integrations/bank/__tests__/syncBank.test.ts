import fs from 'node:fs';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { accounts, bankConnections, transactions } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { callsToday } from '@/services/sync/throttle';
import { EbError, type EbClient } from '../enableBanking';
import { syncBank } from '../syncBank';

const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}.json`, 'utf8'));
const now = new Date('2026-09-13T12:00:00+02:00');

// A fake client over the recorded pages; `fail` makes one account's calls throw.
function fakeClient(opts: { fail?: Record<string, EbError> } = {}) {
  const calls: string[] = [];
  const client: EbClient = {
    application: async () => fx('application'),
    aspsps: async () => [],
    auth: async () => fx('auth'),
    session: async () => fx('sessions'),
    deleteSession: async () => {},
    transactions: async (uid, from, key) => {
      calls.push(`tx ${uid} ${from} ${key ?? ''}`.trim());
      if (opts.fail?.[uid]) throw opts.fail[uid];
      return key ? fx('accounts-transactions-p2') : fx('accounts-transactions-p1');
    },
    balances: async (uid) => { calls.push(`bal ${uid}`); return fx('balances').balances; },
  };
  return { client, calls };
}

async function setup() {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  return db;
}

test('inserts booked rows once, follows pages, caches balances, logs one access per account sync', async () => {
  const db = await setup();
  const before = (await db.select().from(transactions)).length;
  const { client, calls } = fakeClient();
  const r1 = await syncBank(db, { client, now, force: true });
  const abn = r1.perConnection.find((c) => c.connectionId === 1)!;
  // p1 (2 booked) + p2 (1 booked, 1 pending); the savings account gets the same pages under its own IBAN.
  expect(abn.accounts.map((a) => [a.accountId, a.status, a.inserted])).toEqual([[1, 'ok', 3], [2, 'ok', 3]]);
  expect(r1.newTransactionIds).toHaveLength((await db.select().from(transactions)).length - before);
  expect(calls.filter((c) => c.startsWith('tx demo-abn-1'))).toEqual(['tx demo-abn-1 2026-09-05', 'tx demo-abn-1 2026-09-05 abc']);
  const [a1] = await db.select().from(accounts).where(eq(accounts.id, 1));
  expect([a1.balanceCents, a1.balanceAsOf]).toEqual([181240, now.toISOString()]);
  expect(callsToday((await getSetting(db, 'bank.calls.1.1')) ?? {}, now)).toBe(1);
  expect((await db.select().from(bankConnections).where(eq(bankConnections.id, 1)))[0].lastSync).toBe(now.toISOString());

  // Four hours later, not forced: new calls, nothing new inserted.
  const r2 = await syncBank(db, { client, now: new Date(now.getTime() + 4 * 3_600_000), force: false });
  expect(r2.perConnection.find((c) => c.connectionId === 1)!.accounts[0]).toMatchObject({ status: 'ok', inserted: 0 });
  // One hour after that, not forced: throttled, no calls.
  const n = calls.length;
  const r3 = await syncBank(db, { client, now: new Date(now.getTime() + 5 * 3_600_000), force: false });
  expect(r3.perConnection[0].accounts[0].status).toBe('throttled');
  expect(calls.length).toBe(n);
});

test('the first sync of an account goes back 180 days; later ones a week before the newest row', async () => {
  const db = await setup();
  await db.delete(transactions).where(eq(transactions.accountId, 3));
  const { client, calls } = fakeClient();
  await syncBank(db, { client, now, force: true });
  expect(calls).toContain('tx demo-bunq-1 2026-03-17');
});

test('429 marks the account throttled and the loop continues; 401 expires the connection; other errors are kept', async () => {
  const db = await setup();
  const { client } = fakeClient({ fail: { 'demo-abn-1': new EbError(429, {}), 'demo-abn-2': new EbError(500, { message: 'boom' }), 'demo-bunq-1': new EbError(401, {}) } });
  const r = await syncBank(db, { client, now, force: true });
  expect(r.perConnection.map((c) => c.accounts.map((a) => a.status))).toEqual([['throttled', 'error'], ['error']]);
  const [c1, c2] = await db.select().from(bankConnections).orderBy(bankConnections.id);
  expect([c1.status, c1.lastError]).toEqual(['error', 'enablebanking 500']);
  expect(c2.status).toBe('expired');
  expect(r.newTransactionIds).toEqual([]);
});

test('an expired or revoked connection is not called', async () => {
  const db = await setup();
  await db.update(bankConnections).set({ validUntil: '2026-09-01' }).where(eq(bankConnections.id, 2));
  await db.update(bankConnections).set({ status: 'revoked' }).where(eq(bankConnections.id, 1));
  const { client, calls } = fakeClient();
  expect((await syncBank(db, { client, now, force: true })).perConnection).toEqual([]);
  expect(calls).toEqual([]);
});

test('a connection in error (offline on open) is retried on the next sync, and a clean sync clears the error', async () => {
  const db = await setup();
  const offline = fakeClient({ fail: { 'demo-abn-1': new EbError(0, {}), 'demo-abn-2': new EbError(0, {}) } });
  await syncBank(db, { client: offline.client, now, force: true });
  expect((await db.select().from(bankConnections).where(eq(bankConnections.id, 1)))[0].status).toBe('error');
  // One account failing again keeps the error, even when the other one succeeds.
  const half = fakeClient({ fail: { 'demo-abn-2': new EbError(500, {}) } });
  const later = new Date(now.getTime() + 60_000);
  const r1 = await syncBank(db, { client: half.client, now: later, force: true });
  expect(r1.perConnection.find((c) => c.connectionId === 1)!.accounts.map((a) => a.status)).toEqual(['ok', 'error']);
  expect((await db.select().from(bankConnections).where(eq(bankConnections.id, 1)))[0].status).toBe('error');
  const { client, calls } = fakeClient();
  const r2 = await syncBank(db, { client, now: new Date(later.getTime() + 60_000), force: true });
  expect(calls).toContain('bal demo-abn-1');
  expect(r2.perConnection.find((c) => c.connectionId === 1)!.accounts.map((a) => a.status)).toEqual(['ok', 'ok']);
  const [c1] = await db.select().from(bankConnections).where(eq(bankConnections.id, 1));
  expect([c1.status, c1.lastError]).toEqual(['active', null]);
});

test('an attempt that never reached the bank (offline) does not use up the daily cap; one the bank answered does', async () => {
  const db = await setup();
  const offline = fakeClient({ fail: { 'demo-abn-1': new EbError(0, {}) } });
  for (let n = 0; n < 5; n++) await syncBank(db, { client: offline.client, now: new Date(now.getTime() + n * 60_000), force: true });
  expect(callsToday((await getSetting(db, 'bank.calls.1.1')) ?? {}, now)).toBe(0);
  const busy = fakeClient({ fail: { 'demo-abn-1': new EbError(500, {}) } });
  await syncBank(db, { client: busy.client, now: new Date(now.getTime() + 10 * 60_000), force: true });
  expect(callsToday((await getSetting(db, 'bank.calls.1.1')) ?? {}, now)).toBe(1);
});

test('a connection lost after the transactions came in still counts: the bank was accessed', async () => {
  const db = await setup();
  const { client } = fakeClient();
  const dropping: EbClient = { ...client, balances: async () => { throw new EbError(0, {}); } };
  await syncBank(db, { client: dropping, now, force: true });
  expect(callsToday((await getSetting(db, 'bank.calls.1.1')) ?? {}, now)).toBe(1);
});
