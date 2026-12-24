import fs from 'node:fs';
import { fixtureAggregator } from '@/test-utils/bankFixtures';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { accounts, alerts, bankConnections, transactions } from '@/data/schema';
import { listConnections } from '@/data/repos/bankConnections';
import { getSetting } from '@/data/repos/settings';
import { raiseAlert } from '@/data/repos/alerts';
import { applicationInfo, listBanksCached, completeConnect, disconnect, hasApplication, parseCallback, saveApplication, startConnect } from '../connect';
import { kindOf } from '../providers/enablebanking/map';
import { testKeyPem } from '@/test-utils/testKeys';

const mockSecrets = new Map<string, string>();
const mockLarge = new Map<string, string>();
const mockPutFails = { on: false };
jest.mock('@/integrations/secrets/registry', () => ({
  secretStore: () => ({
    get: async (k: string) => mockSecrets.get(k) ?? null,
    set: async (k: string, v: string) => { mockSecrets.set(k, v); },
    delete: async (k: string) => { mockSecrets.delete(k); },
  }),
  largeSecretStore: () => ({
    put: async (k: string, v: string) => { if (mockPutFails.on) throw new Error('crypto.getRandomValues must be defined'); mockLarge.set(k, v); },
    get: async (k: string) => mockLarge.get(k) ?? null,
  }),
}));

const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}.json`, 'utf8'));
const pem = testKeyPem;
const now = new Date('2026-09-13T12:00:00+02:00');

function fakeClient() {
  const { agg, calls } = fixtureAggregator();
  return { client: agg, calls };
}
beforeEach(() => { mockSecrets.clear(); mockLarge.clear(); });

test('a prototype key as the state is a mismatch and the session is never asked for', async () => {
  const { db } = makeTestDb();
  const { client } = fakeClient();
  const session = jest.spyOn(client, 'completeConsent');
  await startConnect(db, client, { name: 'ING', country: 'NL' }, now);
  await expect(completeConnect(db, client, 'kompas://bank/callback?code=abc&state=constructor')).rejects.toThrow('state mismatch');
  expect(session).not.toHaveBeenCalled();
});

test('state round-trips, a wrong state is refused, and the connection with its accounts is stored', async () => {
  const { db } = makeTestDb();
  const { client, calls } = fakeClient();
  const { authorizationUrl, state } = await startConnect(db, client, { name: 'ING', country: 'NL' }, now);
  expect(authorizationUrl).toBe(fx('auth').url);
  expect(calls.auth[0]).toEqual({ bank: { name: 'ING', country: 'NL' }, redirectUrl: 'https://mohamedrdwedar.github.io/kompas-bank/callback/', validUntil: '2027-03-12T10:00:00.000Z', state });
  await expect(completeConnect(db, client, 'kompas://bank/callback?code=abc&state=wrong')).rejects.toThrow(/state/);
  const r = await completeConnect(db, client, `kompas://bank/callback?code=abc&state=${state}`);
  expect(r).toEqual({ connectionId: expect.any(Number), accounts: 2, aspspName: 'ING' });
  const [c] = await listConnections(db, now);
  expect([c.aspspName, c.validUntil, c.status, c.accounts.map((a) => a.accountKind)]).toEqual(['ING', '2027-03-12T00:00:00+00:00', 'active', ['current', 'savings']]);
  const [row] = await db.select().from(bankConnections);
  expect(mockSecrets.get(row.sessionIdRef)).toBe(fx('sessions').session_id);
  expect(await getSetting(db, 'eb.pendingConnect')).toBeNull();
  // A second callback with the same (now used) state is refused.
  await expect(completeConnect(db, client, `kompas://bank/callback?code=abc&state=${state}`)).rejects.toThrow(/state/);
});

test('a callback without a code (the owner cancelled at the bank) is refused with the bank error', async () => {
  const { db } = makeTestDb();
  const { client } = fakeClient();
  const { state } = await startConnect(db, client, { name: 'ING', country: 'NL' }, now);
  await expect(completeConnect(db, client, `kompas://bank/callback?state=${state}&error=access_denied`)).rejects.toThrow(/access_denied/);
});

test('renewing a consent replaces the session on the same connection', async () => {
  const { db } = makeTestDb();
  const { client } = fakeClient();
  const first = await startConnect(db, client, { name: 'ABN AMRO', country: 'NL' }, now);
  const { connectionId } = await completeConnect(db, client, `kompas://bank/callback?code=a&state=${first.state}`);
  await db.update(bankConnections).set({ validUntil: '2026-09-15', status: 'expired' });
  const again = await startConnect(db, client, { name: 'ABN AMRO', country: 'NL' }, now, connectionId);
  const r = await completeConnect(db, client, `kompas://bank/callback?code=b&state=${again.state}`);
  expect(r.connectionId).toBe(connectionId);
  const rows = await db.select().from(bankConnections);
  expect(rows.map((x) => [x.id, x.status, x.validUntil])).toEqual([[connectionId, 'active', '2027-03-12T00:00:00+00:00']]);
  expect(await db.select().from(accounts)).toHaveLength(2);
});

test('disconnect ends the session at the bank, forgets it, and keeps accounts and transactions', async () => {
  const { db } = makeTestDb();
  const { client, calls } = fakeClient();
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-09-12', amountCents: -500, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'x', source: 'camt', dedupeHash: 'x', needsReview: 0, createdAt: 't' }]);
  const s = await startConnect(db, client, { name: 'ABN AMRO', country: 'NL' }, now);
  const { connectionId } = await completeConnect(db, client, `kompas://bank/callback?code=a&state=${s.state}`);
  const [row] = await db.select().from(bankConnections);
  await disconnect(db, client, connectionId);
  expect(calls.deleted).toEqual([fx('sessions').session_id]);
  expect(mockSecrets.has(row.sessionIdRef)).toBe(false);
  expect(await listConnections(db, now)).toEqual([]);
  expect((await db.select().from(accounts).where(eq(accounts.id, acc)))[0].connectionId).toBeNull();
  expect(await db.select().from(transactions)).toHaveLength(1);
});

test('saveApplication checks the credentials with the API before storing them', async () => {
  const bad = jest.fn(async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;
  await expect(saveApplication({ applicationId: 'app-1', privateKeyPem: pem }, { fetch: bad, now: () => now })).rejects.toThrow();
  expect(mockSecrets.size + mockLarge.size).toBe(0);
  await expect(saveApplication({ applicationId: 'app-1', privateKeyPem: 'nonsense' }, { fetch: bad, now: () => now })).rejects.toThrow('bad-key');
  const ok = jest.fn(async () => new Response(JSON.stringify(fx('application')), { status: 200 })) as unknown as typeof fetch;
  await saveApplication({ applicationId: ' app-1 ', privateKeyPem: pem }, { fetch: ok, now: () => now });
  expect([mockSecrets.get('eb.applicationId'), mockLarge.get('eb.key')]).toEqual(['app-1', pem.trim()]);
});

test('a save that fails storing the key leaves no half application: the setup form shows again', async () => {
  mockSecrets.clear(); mockLarge.clear();
  const ok = jest.fn(async () => new Response(JSON.stringify(fx('application')), { status: 200 })) as unknown as typeof fetch;
  mockPutFails.on = true;
  await expect(saveApplication({ applicationId: 'app-1', privateKeyPem: pem }, { fetch: ok, now: () => now })).rejects.toThrow();
  mockPutFails.on = false;
  expect(mockSecrets.get('eb.applicationId')).toBeUndefined();
  expect(await hasApplication()).toBe(false);
});

test('an id stored without its key (a phone hit by the old order) counts as not set up', async () => {
  mockSecrets.clear(); mockLarge.clear();
  mockSecrets.set('eb.applicationId', 'app-1');
  expect(await hasApplication()).toBe(false);
  mockLarge.set('eb.key', pem);
  expect(await hasApplication()).toBe(true);
});

test('applicationInfo gives the first 8 characters of the id, never the key', async () => {
  mockSecrets.clear(); mockLarge.clear();
  expect(await applicationInfo()).toEqual({ configured: false, appId: '', appIdShort: '' });
  mockSecrets.set('eb.applicationId', '3f9a1c2e-7b4d-4a10');
  mockLarge.set('eb.key', pem);
  expect(await applicationInfo()).toEqual({ configured: true, appId: '3f9a1c2e-7b4d-4a10', appIdShort: '3f9a1c2e' });
});

test('saveApplication with an empty key re-checks with the stored key and replaces only the id', async () => {
  mockSecrets.clear(); mockLarge.clear();
  mockSecrets.set('eb.applicationId', 'old-app'); mockLarge.set('eb.key', pem.trim());
  const ok = jest.fn(async () => new Response(JSON.stringify(fx('application')), { status: 200 })) as unknown as typeof fetch;
  await saveApplication({ applicationId: ' new-app ', privateKeyPem: '  ' }, { fetch: ok, now: () => now });
  expect(ok).toHaveBeenCalledTimes(1);
  expect([mockSecrets.get('eb.applicationId'), mockLarge.get('eb.key')]).toEqual(['new-app', pem.trim()]);
  const bad = jest.fn(async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;
  await expect(saveApplication({ applicationId: 'other', privateKeyPem: '' }, { fetch: bad, now: () => now })).rejects.toThrow();
  expect(mockSecrets.get('eb.applicationId')).toBe('new-app');
  mockLarge.clear();
  await expect(saveApplication({ applicationId: 'x', privateKeyPem: '' }, { fetch: ok, now: () => now })).rejects.toThrow('bad-key');
});

test('the bank list is fetched once a day, ABN AMRO first, then alphabetical', async () => {
  const { db } = makeTestDb();
  const { client, calls } = fakeClient();
  expect((await listBanksCached(db, client, now)).map((a) => a.name)).toEqual(['ABN AMRO', 'bunq', 'ING', 'Rabobank']);
  await listBanksCached(db, client, new Date(now.getTime() + 3_600_000));
  expect(calls.banks).toBe(1);
  await listBanksCached(db, client, new Date(now.getTime() + 25 * 3_600_000));
  expect(calls.banks).toBe(2);
});

test('helpers: account kinds and callback parsing', () => {
  expect(['CACC', 'SVGS', 'CARD', 'LOAN', null].map(kindOf)).toEqual(['current', 'savings', 'card', 'other', 'current']);
  expect(parseCallback('kompas://bank/callback?code=a%2Bb&state=s1')).toEqual({ code: 'a+b', state: 's1', error: null });
});

test('starting a second bank before finishing the first keeps both consents completable; stale ones expire', async () => {
  const { db } = makeTestDb();
  const { client } = fakeClient();
  const ing = await startConnect(db, client, { name: 'ING', country: 'NL' }, now);
  const abn = await startConnect(db, client, { name: 'ABN AMRO', country: 'NL' }, new Date(now.getTime() + 60_000));
  expect((await completeConnect(db, client, `kompas://bank/callback?code=a&state=${ing.state}`)).aspspName).toBe('ING');
  expect((await completeConnect(db, client, `kompas://bank/callback?code=b&state=${abn.state}`)).aspspName).toBe('ABN AMRO');
  expect(await getSetting(db, 'eb.pendingConnect')).toBeNull();
  // A consent started more than a day ago is forgotten when the next one starts.
  const old = await startConnect(db, client, { name: 'bunq', country: 'NL' }, now);
  await startConnect(db, client, { name: 'ING', country: 'NL' }, new Date(now.getTime() + 25 * 3_600_000));
  await expect(completeConnect(db, client, `kompas://bank/callback?code=c&state=${old.state}`)).rejects.toThrow(/state/);
});

// After a restore Reconnect opens Add bank: the same accounts then come in under a second connection.
describe('the same accounts under a second connection', () => {
  const abn = { name: 'ABN AMRO', country: 'NL' };
  type Agg = ReturnType<typeof fakeClient>['client'];
  const connect = async (db: Parameters<typeof startConnect>[0], client: Agg, id: number | null = null) =>
    (await completeConnect(db, client, `kompas://bank/callback?code=a&state=${(await startConnect(db, client, abn, now, id)).state}`)).connectionId;
  const ids = async (db: Parameters<typeof startConnect>[0]) => (await db.select().from(bankConnections)).map((c) => c.id);
  const none = (client: Agg): Agg => ({ ...client, completeConsent: async (code) => ({ ...(await client.completeConsent(code)), accounts: [] }) });
  const first = (client: Agg): Agg => ({ ...client, completeConsent: async (code) => { const s = await client.completeConsent(code); return { ...s, accounts: s.accounts.slice(0, 1) }; } });

  test('the first connection goes, with its session, its open consent rows and a renewal still open at the bank', async () => {
    const { db } = makeTestDb();
    const { client, calls } = fakeClient();
    const old = await connect(db, client);
    const [{ sessionIdRef }] = await db.select().from(bankConnections);
    const row = (key: string, scheduleAt: string | null) => raiseAlert(db, { kind: 'bank_session_expiring', dedupeKey: key, severity: 'warn', payload: {}, scheduleAt, route: null }, now);
    await row(`bank_session_expiring:${old}:2026-09-15:3`, null);
    await row(`bank_session_expiring:${old}:2026-09-15:0`, '2099-01-01T09:00:00');
    await row(`bank_session_expiring:${old}:2026-03-01:3`, null);
    await db.update(alerts).set({ acknowledgedAt: 't' }).where(eq(alerts.dedupeKey, `bank_session_expiring:${old}:2026-03-01:3`));
    await row(`bank_session_expiring:${old}7:2026-09-15:3`, null);
    const open = await startConnect(db, client, abn, now, old);
    const next = await connect(db, client);
    expect(await ids(db)).toEqual([next]);
    expect((await db.select().from(accounts)).map((a) => a.connectionId)).toEqual([next, next]);
    expect((await db.select().from(alerts)).map((a) => a.dedupeKey)).toEqual([`bank_session_expiring:${old}:2026-03-01:3`, `bank_session_expiring:${old}7:2026-09-15:3`]);
    expect(mockSecrets.has(sessionIdRef)).toBe(false);
    expect(calls.deleted).toEqual([]); // the bank may see one consent: ending the old session could end the new one
    await expect(completeConnect(db, client, `kompas://bank/callback?code=b&state=${open.state}`)).rejects.toThrow('state mismatch');
    expect(await ids(db)).toEqual([next]);
  });

  test('one that still holds an account, and one that never had any, stay', async () => {
    const { db } = makeTestDb();
    const { client } = fakeClient();
    const both = await connect(db, client);
    const empty = await connect(db, none(client));
    const one = await connect(db, first(client));
    expect(await ids(db)).toEqual([both, empty, one]);
    expect((await listConnections(db, now)).map((c) => c.accounts.length)).toEqual([1, 0, 1]);
  });

  test('a new connection that fails leaves the old one alone', async () => {
    const { db } = makeTestDb();
    const { client } = fakeClient();
    const old = await connect(db, client);
    await expect(connect(db, { ...client, completeConsent: async () => { throw new Error('down'); } })).rejects.toThrow('down');
    const { state } = await startConnect(db, client, abn, now);
    await expect(completeConnect(db, client, `kompas://bank/callback?error=access_denied&state=${state}`)).rejects.toThrow('access_denied');
    expect((await listConnections(db, now)).map((c) => [c.id, c.accounts.length])).toEqual([[old, 2]]);
  });
});
