import { eq } from 'drizzle-orm';
import { sourceRows } from '../settings/sources';
import { loadSettingsSnapshot } from '../useSettingsData';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertConnection, setConnectionStatus } from '@/data/repos/bankConnections';
import { insertMailAccount } from '@/data/repos/mail';
import { upsertSourceRow } from '@/data/repos/receiptSources';
import { bankConnections } from '@/data/schema';
import type { Db } from '@/data/db';

const now = new Date('2026-10-05T12:00:00Z');
const rows = async (db: Db, lang: 'en' | 'nl' = 'en') => Object.fromEntries(sourceRows({ demo: false, lang, real: { snap: await loadSettingsSnapshot(db, now), needsReview: 0 } }).rows.map((r) => [r.key, r]));
const connect = async (db: Db, validUntil: string, lastSync: string | null = '2026-10-05T09:00:00Z', aspspName = 'ABN AMRO') => {
  const id = await insertConnection(db, { aspspName, aspspCountry: 'NL', validUntil, sessionIdRef: `eb.session.${aspspName}` });
  await db.update(bankConnections).set({ lastSync }).where(eq(bankConnections.id, id));
  return id;
};

test('a consent ending within 14 days: the end date and Reconnect, no connected chip', async () => {
  const { db } = makeTestDb();
  const id = await connect(db, '2026-10-14');
  const { bank } = await rows(db);
  expect(bank).toMatchObject({ sub: 'Consent until 14 Oct', renew: { connectionId: id, name: 'ABN AMRO', country: 'NL' }, route: '/settings/sources/banks' });
  expect(bank.chip).toBeUndefined();
  expect((await rows(db, 'nl')).bank.sub).toBe('Toestemming tot 14 okt');
});

test('the bank row shows the worst bank: an ended consent beats one ending soon, and prints no end date', async () => {
  const { db } = makeTestDb();
  await connect(db, '2026-10-14');
  const gone = await connect(db, '2027-01-01', undefined, 'bunq');
  await setConnectionStatus(db, gone, 'expired');
  expect((await rows(db)).bank).toMatchObject({ sub: 'bunq is disconnected', renew: { connectionId: gone } });
});

test('a bank that never updated reads "not updated yet"', async () => {
  const { db } = makeTestDb();
  await connect(db, '2027-01-01', null);
  expect((await rows(db)).bank).toMatchObject({ sub: 'not updated yet', chip: 'connected' });
});

test('a failing bank is not called disconnected: the last update, no Reconnect, and its row opens the bank', async () => {
  const { db } = makeTestDb();
  const id = await connect(db, '2027-01-01', '2026-10-02T09:00:00Z');
  await setConnectionStatus(db, id, 'error', 'bank 500');
  const { bank } = await rows(db);
  expect(bank).toMatchObject({ sub: 'not updated for 3 days', route: `/settings/sources/banks/${id}` });
  expect([bank.renew, bank.chip]).toEqual([undefined, undefined]);
  await db.update(bankConnections).set({ lastSync: '2026-10-05T09:00:00Z' });
  expect((await rows(db)).bank.sub).toBe('updated 11:00');
});

test('a healthy bank keeps the row it had', async () => {
  const { db } = makeTestDb();
  await connect(db, '2027-01-01');
  expect((await rows(db)).bank).toMatchObject({ sub: '1 connection', chip: 'connected' });
});

test('Sign in again: a lost mailbox or shop sign-in, never a shop the owner signed out of or never signed in to', async () => {
  const { db } = makeTestDb();
  await upsertSourceRow(db, { sourceId: 'lidl', status: 'not_logged_in', lastError: null, lastSync: '2026-10-01T06:00:00Z' }, now);
  let r = await rows(db);
  expect(r.shops.chip).toBeUndefined();
  expect(r.shops.sub).not.toBe('not updated for 4 days');
  await upsertSourceRow(db, { sourceId: 'ah', status: 'not_logged_in', lastError: 'ah: not logged in' }, now);
  await insertMailAccount(db, { provider: 'gmail_api', address: 'a@gmail.com', display: 'a', status: 'expired', secretRef: 's', createdAt: 't', lastSync: '2026-10-02T09:00:00Z' });
  r = await rows(db);
  expect(r.shops).toMatchObject({ chip: 'sign-in', sub: 'not updated yet', route: '/settings/sources/shops' });
  expect(r.email).toMatchObject({ chip: 'sign-in', sub: 'not updated for 3 days', route: '/settings/sources/email' });
});

test('demo ?state=status is the Task 5 frame', () => {
  const r = sourceRows({ demo: true, lang: 'en', state: 'status' }).rows;
  expect(r.map((x) => [x.key, x.chip, x.sub, !!x.renew])).toEqual([
    ['bank', undefined, 'Consent until 14 Oct', true],
    ['import', undefined, 'Last file 12 Sep · 421 transactions', false],
    ['shops', 'sign-in', 'not updated yet', false],
    ['email', 'sign-in', 'not updated for 3 days', false],
    ['scan', undefined, '3 receipts this period', false],
  ]);
});
