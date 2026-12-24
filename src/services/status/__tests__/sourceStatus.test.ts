import { makeTestDb } from '@/data/__tests__/testDb';
import { getSourceRow, upsertSourceRow } from '@/data/repos/receiptSources';
import { createJumboSource } from '@/integrations/receipts/providers/jumbo';
import { NotLoggedIn, type ReceiptSource } from '@/integrations/receipts/source';
import { createTokenKeeper } from '@/integrations/receipts/storeAuth';
import { syncReceipts } from '@/services/sync/syncReceipts';
import { bankStatus, mailStatus, shopStatus, todayStatus } from '../sourceStatus';

const now = new Date('2026-10-05T12:00:00Z');
const bank = (over: Partial<Parameters<typeof bankStatus>[0]> = {}) => ({ id: 3, aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-01-01', status: 'active' as const, lastSync: '2026-10-05T09:00:00Z', ...over });
const reconnect = { connectionId: 3, name: 'ABN AMRO', country: 'NL' };

test('a bank updated this morning has no problem', () => {
  expect(bankStatus(bank(), now)).toEqual({ id: 'bank:3', kind: 'bank', name: 'ABN AMRO', lastUpdateAt: '2026-10-05T09:00:00Z', problem: null, consentEnd: '2027-01-01', daysLeft: null, renew: null, route: '/settings/sources/banks/3' });
});

test('stale only after more than 24 hours', () => {
  expect(bankStatus(bank({ lastSync: '2026-10-04T12:00:00Z' }), now).problem).toBeNull();
  expect(bankStatus(bank({ lastSync: '2026-10-04T11:59:59Z' }), now).problem).toBe('stale');
});

test('a bank that never synced has no date and is not reported as broken', () => {
  expect(bankStatus(bank({ lastSync: null }), now)).toMatchObject({ lastUpdateAt: null, problem: null, renew: null });
});

test.each([
  ['today, later', '2026-10-05T18:00:00Z', '2026-10-05', 0],
  ['today, date only', '2026-10-05', '2026-10-05', 0],
  ['tomorrow', '2026-10-06', '2026-10-06', 1],
  ['tomorrow in Amsterdam, still today in UTC', '2026-10-05T22:30:00Z', '2026-10-06', 1],
  ['13 days, date only', '2026-10-18', '2026-10-18', 13],
  ['14 days, inside 14 x 24 hours', '2026-10-19T09:00:00+00:00', '2026-10-19', 14],
])('consent ending %s is consent-soon with a reconnect', (_, validUntil, consentEnd, daysLeft) => {
  expect(bankStatus(bank({ validUntil }), now)).toMatchObject({ problem: 'consent-soon', consentEnd, daysLeft, renew: reconnect });
});

// The window is deriveStatus's (14 x 24 hours), so the bank screen and this function never disagree.
test.each(['2026-10-19', '2026-10-19T12:00:00Z', '2026-10-20', '2026-10-20T00:00:00Z'])('consent ending %s is not yet soon', (validUntil) => {
  expect(bankStatus(bank({ validUntil }), now)).toMatchObject({ problem: null, daysLeft: null, renew: null });
});

test('days left is never negative when Amsterdam is already on the next day', () => {
  expect(bankStatus(bank({ validUntil: '2026-10-05' }), new Date('2026-10-05T22:30:00Z'))).toMatchObject({ problem: 'consent-soon', daysLeft: 0 });
});

test('a consent that ended an hour ago says reconnect, never "ends in 0 days"', () => {
  for (const status of ['active', 'expiring', 'expired'] as const) {
    expect(bankStatus(bank({ status, validUntil: '2026-10-05T11:00:00Z' }), now)).toMatchObject({ problem: 'expired', daysLeft: null, renew: reconnect });
  }
});

test('a refusal by the bank holds before the consent date', () => {
  expect(bankStatus(bank({ status: 'expired' }), now)).toMatchObject({ problem: 'expired', daysLeft: null, renew: reconnect });
});

test('a failed sync is failing, not expired; the consent date still counts', () => {
  expect(bankStatus(bank({ status: 'error' }), now)).toMatchObject({ problem: 'failing', daysLeft: null, renew: null });
  expect(bankStatus(bank({ status: 'error', validUntil: '2026-10-14' }), now)).toMatchObject({ problem: 'consent-soon', daysLeft: 9, renew: reconnect });
  expect(bankStatus(bank({ status: 'error', validUntil: '2026-10-01' }), now)).toMatchObject({ problem: 'expired', renew: reconnect });
});

test('a revoked connection never asks to be reconnected', () => {
  expect(bankStatus(bank({ status: 'revoked', validUntil: '2026-10-01', lastSync: null }), now)).toMatchObject({ problem: null, renew: null, consentEnd: null });
});

test('Today takes the worst bank problem and no mail or shop one', () => {
  const soon = bankStatus(bank({ id: 1, validUntil: '2026-10-14' }), now);
  const gone = bankStatus(bank({ id: 2, validUntil: '2026-10-01' }), now);
  const failing = bankStatus(bank({ id: 5, status: 'error' }), now);
  const stale = bankStatus(bank({ id: 4, lastSync: '2026-10-01T00:00:00Z' }), now);
  expect(todayStatus([stale, failing, soon, gone])!.id).toBe('bank:2');
  expect(todayStatus([stale, failing, soon])!.id).toBe('bank:1');
  expect(todayStatus([stale, failing])!.id).toBe('bank:5');
  expect(todayStatus([bankStatus(bank(), now), stale])!.id).toBe('bank:4');
  expect(todayStatus([bankStatus(bank(), now), mailStatus({ id: 1, provider: 'gmail', address: 'a@b.c', status: 'expired', lastSync: null }, now)])).toBeNull();
});

test('mail maps its own states', () => {
  const mail = { id: 1, provider: 'gmail', address: 'a@b.c', status: 'connected' as const, lastSync: null as string | null };
  expect(mailStatus(mail, now)).toMatchObject({ id: 'mail:1', name: 'a@b.c', problem: null, lastUpdateAt: null, route: '/settings/sources/email' });
  expect(mailStatus({ ...mail, lastSync: '2026-10-04T11:00:00Z' }, now).problem).toBe('stale');
  expect(mailStatus({ ...mail, status: 'expired' }, now).problem).toBe('login');
  expect(mailStatus({ ...mail, status: 'error' }, now).problem).toBe('failing');
});

test('a shop maps its own states, stale only after 7 days', () => {
  const shop = { sourceId: 'ah', status: 'ok' as const, lastSync: '2026-10-03T06:00:00Z' as string | null, consecutiveFailures: 0, lastError: null as string | null };
  expect(shopStatus(shop, 'Albert Heijn', now)).toMatchObject({ id: 'shop:ah', name: 'Albert Heijn', problem: null, route: '/settings/sources/shops' });
  expect(shopStatus({ ...shop, lastSync: '2026-09-28T11:00:00Z' }, 'Albert Heijn', now).problem).toBe('stale');
  expect(shopStatus({ ...shop, lastSync: null }, 'Albert Heijn', now)).toMatchObject({ problem: null, lastUpdateAt: null });
  expect(shopStatus({ ...shop, status: 'not_logged_in', lastError: 'not signed in' }, 'Albert Heijn', now).problem).toBe('login');
  // Signed out by the owner, or never signed in: no lost sign-in, so nothing to ask, however old the last update.
  expect(shopStatus({ ...shop, status: 'not_logged_in', lastSync: '2026-09-01T00:00:00Z' }, 'Albert Heijn', now).problem).toBeNull();
  expect(shopStatus({ ...shop, status: 'error', consecutiveFailures: 2 }, 'Albert Heijn', now).problem).toBeNull();
  expect(shopStatus({ ...shop, status: 'error', consecutiveFailures: 3 }, 'Albert Heijn', now).problem).toBe('failing');
});

test('equal problems: fewest days left first, then the oldest update', () => {
  const soon = (id: number, validUntil: string, lastSync: string | null) => bankStatus(bank({ id, validUntil, lastSync }), now);
  expect(todayStatus([soon(1, '2026-10-14', '2026-10-05T09:00:00Z'), soon(2, '2026-10-08', '2026-10-05T09:00:00Z')])!.id).toBe('bank:2');
  expect(todayStatus([soon(1, '2026-10-14', '2026-10-05T09:00:00Z'), soon(2, '2026-10-14', '2026-10-05T08:00:00Z')])!.id).toBe('bank:2');
  expect(todayStatus([soon(1, '2026-10-14', '2026-10-05T09:00:00Z'), soon(2, '2026-10-14', null)])!.id).toBe('bank:2');
});

test('an unparseable consent date gives no end date instead of throwing', () => {
  expect(bankStatus(bank({ validUntil: 'soon' }), now)).toMatchObject({ consentEnd: null, problem: null });
  expect(bankStatus(bank({ validUntil: '', status: 'expired' }), now)).toMatchObject({ consentEnd: null, problem: 'expired', renew: reconnect });
});

// "Sign in again" follows what the app really writes: the sync keeps why the shop ended the session, a sign out keeps nothing.
test('a session the shop ended asks to sign in again; signing out of the same shop does not', async () => {
  const { db } = makeTestDb();
  const ended = { id: 'ah', auth: 'webview_oauth', health: async () => ({ loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }), listReceipts: async () => { throw new NotLoggedIn('ah'); } } as unknown as ReceiptSource;
  await syncReceipts(db, { force: true, now, sources: [ended] });
  expect(shopStatus((await getSourceRow(db, 'ah'))!, 'Albert Heijn', now).problem).toBe('login');
  const secrets = { get: async () => null, set: async () => undefined, delete: async () => undefined };
  await createTokenKeeper({ sourceId: 'ah', secrets, db: () => db, refresh: async () => { throw new Error('unused'); } }).forget();
  expect(shopStatus((await getSourceRow(db, 'ah'))!, 'Albert Heijn', now).problem).toBeNull();
});

test('signing out of Jumbo clears the lost sign-in too', async () => {
  const { db } = makeTestDb();
  await upsertSourceRow(db, { sourceId: 'jumbo', status: 'not_logged_in', lastError: 'jumbo: not logged in' }, now);
  const secrets = { get: async () => null, set: async () => undefined, delete: async () => undefined };
  await createJumboSource({ secrets, db: () => db, get: async () => ({ status: 200, body: '{}' }), clearSession: async () => undefined }).logout!();
  expect(shopStatus((await getSourceRow(db, 'jumbo'))!, 'Jumbo', now).problem).toBeNull();
});
