import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { accounts, bankConnections, transactions } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { callsToday } from '@/services/sync/throttle';
import { fixtureAggregator } from '@/test-utils/bankFixtures';
import { BankAuthError, BankHttpError, BankNetworkError, BankRateLimited, type BankAggregator } from '../types';
import { syncBank } from '../syncBank';

const now = new Date('2026-09-13T12:00:00+02:00');

// The recorded pages as a neutral aggregator; `fail` makes one account's calls throw.
function fakeClient(opts: { fail?: Record<string, Error> } = {}) {
  const { agg, calls } = fixtureAggregator(opts);
  return { client: agg, calls: calls.log };
}
const http = (status: number) => new BankHttpError(status, `enablebanking ${status}`);

async function setup() {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  return db;
}

test('inserts booked rows once, follows pages, caches balances, logs one access per account sync', async () => {
  const db = await setup();
  const before = (await db.select().from(transactions)).length;
  const { client, calls } = fakeClient();
  const r1 = await syncBank(db, { aggregator: client, now, force: true });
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
  const r2 = await syncBank(db, { aggregator: client, now: new Date(now.getTime() + 4 * 3_600_000), force: false });
  expect(r2.perConnection.find((c) => c.connectionId === 1)!.accounts[0]).toMatchObject({ status: 'ok', inserted: 0 });
  // One hour after that, not forced: throttled, no calls.
  const n = calls.length;
  const r3 = await syncBank(db, { aggregator: client, now: new Date(now.getTime() + 5 * 3_600_000), force: false });
  expect(r3.perConnection[0].accounts[0].status).toBe('throttled');
  expect(calls.length).toBe(n);
});

test('the first sync of an account goes back 180 days; later ones a week before the newest row', async () => {
  const db = await setup();
  await db.delete(transactions).where(eq(transactions.accountId, 3));
  const { client, calls } = fakeClient();
  await syncBank(db, { aggregator: client, now, force: true });
  expect(calls).toContain('tx demo-bunq-1 2026-03-17');
});

// A pay-later order read from mail books its spend on the account (source 'manual'). It is no booking of the bank's: counted as the
// newest one, a reconnect on 13 Sep after a gap would start at 5 Sep and never read the debits of 26 Aug to 4 Sep.
test('the start of the fetch follows the newest row that came from the bank or a statement, not a manual one', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  const row = (bookingDate: string, source: string) => db.insert(transactions).values({ accountId: 3, bookingDate, amountCents: -1000, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'k', source, dedupeHash: `${source}${bookingDate}`, createdAt: 't' });
  const start = async () => {
    const { client, calls } = fakeClient();
    await syncBank(db, { aggregator: client, now, force: true });
    await db.delete(transactions).where(eq(transactions.accountId, 3));
    return calls.find((c) => c.startsWith('tx demo-bunq-1'));
  };
  await db.delete(transactions).where(eq(transactions.accountId, 3));
  await row('2026-09-12', 'manual');
  expect(await start()).toBe('tx demo-bunq-1 2026-03-17'); // only a manual row: as a new account
  await row('2026-08-25', 'enablebanking');
  await row('2026-09-12', 'manual');
  expect(await start()).toBe('tx demo-bunq-1 2026-08-18');
  await row('2026-08-25', 'enablebanking');
  await row('2026-08-30', 'camt');
  await row('2026-09-12', 'manual');
  const prepared = jest.spyOn(raw, 'prepare');
  expect(await start()).toBe('tx demo-bunq-1 2026-08-23');
  const newest = prepared.mock.calls.map((c) => c[0]).find((q) => /order by "transactions"\."booking_date" desc limit/.test(q))!;
  prepared.mockRestore();
  expect(newest).toContain('"source"');
  expect(raw.prepare(`explain query plan ${newest}`).all(3, 'manual', 1)).toEqual([expect.objectContaining({ detail: 'SEARCH transactions USING INDEX transactions_account_booking_idx (account_id=?)' })]);
});

test('429 marks the account throttled and the loop continues; 401 expires the connection; other errors are kept', async () => {
  const db = await setup();
  const { client } = fakeClient({ fail: { 'demo-abn-1': new BankRateLimited('429'), 'demo-abn-2': http(500), 'demo-bunq-1': new BankAuthError('401') } });
  const r = await syncBank(db, { aggregator: client, now, force: true });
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
  expect((await syncBank(db, { aggregator: client, now, force: true })).perConnection).toEqual([]);
  expect(calls).toEqual([]);
});

test('a connection in error (offline on open) is retried on the next sync, and a clean sync clears the error', async () => {
  const db = await setup();
  const offline = fakeClient({ fail: { 'demo-abn-1': new BankNetworkError('offline'), 'demo-abn-2': new BankNetworkError('offline') } });
  await syncBank(db, { aggregator: offline.client, now, force: true });
  expect((await db.select().from(bankConnections).where(eq(bankConnections.id, 1)))[0].status).toBe('error');
  // One account failing again keeps the error, even when the other one succeeds.
  const half = fakeClient({ fail: { 'demo-abn-2': http(500) } });
  const later = new Date(now.getTime() + 60_000);
  const r1 = await syncBank(db, { aggregator: half.client, now: later, force: true });
  expect(r1.perConnection.find((c) => c.connectionId === 1)!.accounts.map((a) => a.status)).toEqual(['ok', 'error']);
  expect((await db.select().from(bankConnections).where(eq(bankConnections.id, 1)))[0].status).toBe('error');
  const { client, calls } = fakeClient();
  const r2 = await syncBank(db, { aggregator: client, now: new Date(later.getTime() + 60_000), force: true });
  expect(calls).toContain('bal demo-abn-1');
  expect(r2.perConnection.find((c) => c.connectionId === 1)!.accounts.map((a) => a.status)).toEqual(['ok', 'ok']);
  const [c1] = await db.select().from(bankConnections).where(eq(bankConnections.id, 1));
  expect([c1.status, c1.lastError]).toEqual(['active', null]);
});

test('an attempt that never reached the bank (offline) does not use up the daily cap; one the bank answered does', async () => {
  const db = await setup();
  const offline = fakeClient({ fail: { 'demo-abn-1': new BankNetworkError('offline') } });
  for (let n = 0; n < 5; n++) await syncBank(db, { aggregator: offline.client, now: new Date(now.getTime() + n * 60_000), force: true });
  expect(callsToday((await getSetting(db, 'bank.calls.1.1')) ?? {}, now)).toBe(0);
  const busy = fakeClient({ fail: { 'demo-abn-1': http(500) } });
  await syncBank(db, { aggregator: busy.client, now: new Date(now.getTime() + 10 * 60_000), force: true });
  expect(callsToday((await getSetting(db, 'bank.calls.1.1')) ?? {}, now)).toBe(1);
});

test('a connection lost after the transactions came in still counts: the bank was accessed', async () => {
  const db = await setup();
  const { client } = fakeClient();
  const dropping: BankAggregator = { ...client, balances: async () => { throw new BankNetworkError('offline'); } };
  await syncBank(db, { aggregator: dropping, now, force: true });
  expect(callsToday((await getSetting(db, 'bank.calls.1.1')) ?? {}, now)).toBe(1);
});

// Deep review C4: a sync after a statement import does not double the rows; two equal same-day bookings both land.
test('C4: sync rows are deduped against imported (camt) rows and equal bookings without a reference are both kept', async () => {
  const db = await setup();
  const { client } = fakeClient();
  const bt = (over: Partial<import('../types').BankTransaction>) => ({ reference: null, amountCents: -1250, currency: 'EUR', booked: true, bookingDate: '2026-09-10', valueDate: '2026-09-10', counterpartyName: 'Cafe', counterpartyIban: null, remittance: ['Koffie'], bankCode: null, ...over });
  const items = [bt({}), bt({}), bt({ amountCents: -300, remittance: ['Thee'] }), bt({ reference: 'REF1', amountCents: -777, remittance: ['Boek'] })];
  const agg: BankAggregator = { ...client, transactions: async () => ({ items, cursor: null }), balances: async () => [] };
  const [acc] = await db.select().from(accounts).where(eq(accounts.id, 1));
  const { bankTransactionToRow } = require('../mapTransaction');
  const probe = bankTransactionToRow(items[2], { id: 1, iban: acc.iban, aspspName: 'ABN AMRO' }, 'x', now);
  // An imported statement row for the Thee booking (other hash, same day, amount and description) and one already stored by REF1.
  await db.insert(transactions).values([
    { ...probe, source: 'camt', dedupeHash: 'stmt:1', externalRef: null },
    { ...probe, amountCents: -777, descriptionRaw: 'x', source: 'enablebanking', dedupeHash: 'old', externalRef: 'REF1' },
  ]);
  const before = (await db.select().from(transactions).where(eq(transactions.accountId, 1))).length;
  const r = await syncBank(db, { aggregator: agg, now, force: true });
  const rows = await db.select().from(transactions).where(eq(transactions.accountId, 1));
  expect(rows.length - before).toBe(2); // the two Koffie rows only: Thee matched the import, REF1 was stored already
  expect(r.newTransactionIds.length).toBeGreaterThanOrEqual(2);
});

// The rows of a page that were stored alone would be the newest ones: the next run started a week before them, past the older pages.
test('a fetch that stops on page 2 stores nothing of that account, and the next run starts where it did', async () => {
  const db = await setup();
  await db.delete(transactions).where(eq(transactions.accountId, 3));
  const { client, calls } = fakeClient();
  const stops: BankAggregator = { ...client, transactions: async (id, from, key) => { const page = await client.transactions(id, from, key); if (id === 'demo-bunq-1' && key) throw http(500); return page; } };
  const mine = async () => (await db.select().from(transactions).where(eq(transactions.accountId, 3))).length;
  const r1 = await syncBank(db, { aggregator: stops, now, force: true });
  expect(r1.perConnection.find((c) => c.connectionId === 2)!.accounts[0]).toMatchObject({ status: 'error', inserted: 0 });
  expect(await mine()).toBe(0);
  // The bank was asked: one of the day's four calls is used. It is no success, so the next run does not wait three hours.
  expect(callsToday((await getSetting(db, 'bank.calls.2.3')) ?? {}, now)).toBe(1);
  expect(await getSetting(db, 'bank.lastSuccess.3')).toBeNull();
  calls.length = 0;
  const r2 = await syncBank(db, { aggregator: client, now: new Date(now.getTime() + 60_000), force: false });
  expect(calls.filter((c) => c.startsWith('tx demo-bunq-1'))).toEqual(['tx demo-bunq-1 2026-03-17', 'tx demo-bunq-1 2026-03-17 abc']);
  expect(r2.perConnection.find((c) => c.connectionId === 2)!.accounts[0]).toMatchObject({ status: 'ok', inserted: 3 });
  expect(await mine()).toBe(3);
});

test('a write that fails half-way stores none of the rows and reports none as new', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  await db.delete(transactions).where(eq(transactions.accountId, 3));
  raw.exec("create trigger stop before insert on transactions when new.account_id = 3 and (select count(*) from transactions where account_id = 3) = 2 begin select raise(abort, 'disk full'); end");
  const r = await syncBank(db, { aggregator: fakeClient().client, now, force: true });
  const rows = await db.select().from(transactions);
  expect(rows.filter((t) => t.accountId === 3)).toEqual([]);
  expect(r.perConnection.find((c) => c.connectionId === 2)!.accounts[0]).toMatchObject({ status: 'error', inserted: 0 });
  expect(r.newTransactionIds.filter((id) => !rows.some((t) => t.id === id))).toEqual([]);
});
