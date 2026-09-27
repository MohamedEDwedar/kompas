import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, transactions } from '@/data/schema';
import { upsertAccount, insertTransactions } from '../import';
import { deleteConnection, deriveStatus, insertConnection, listConnections, maskIban, setAccountInBudget, setConnectionStatus, upsertAccountsForConnection } from '../bankConnections';

const now = new Date('2026-09-13T12:00:00+02:00');

test('status derivation', () => {
  expect(deriveStatus({ status: 'active', validUntil: '2027-03-12' }, now)).toBe('active');
  expect(deriveStatus({ status: 'active', validUntil: '2026-09-16' }, now)).toBe('expiring');
  expect(deriveStatus({ status: 'active', validUntil: '2026-09-12' }, now)).toBe('expired');
  expect(deriveStatus({ status: 'revoked', validUntil: '2027-03-12' }, now)).toBe('revoked');
  expect(deriveStatus({ status: 'error', validUntil: '2027-03-12' }, now)).toBe('error');
  expect(deriveStatus({ status: 'expired', validUntil: '2027-03-12' }, now)).toBe('expired'); // the bank said 401 before the date
  expect(deriveStatus({ status: 'active', validUntil: '2026-09-16T12:00:00.000Z' }, now)).toBe('expiring');
});
test('maskIban keeps only the last four digits', () => { expect(maskIban('NL91ABNA0417161234')).toBe('NL•• •••• 1234'); });

test('a connection with its accounts: insert, list with derived status and balances, re-link idempotently', async () => {
  const { db } = makeTestDb();
  const id = await insertConnection(db, { aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-03-12', sessionIdRef: 'eb.session.1' });
  const ids = await upsertAccountsForConnection(db, id, [
    { externalId: 'uid-1', iban: 'NL00ABNA0000001234', name: 'ABN AMRO betaal', accountKind: 'current' },
    { externalId: 'uid-2', iban: 'NL00ABNA0000005678', name: 'ABN AMRO spaar', accountKind: 'savings' },
  ]);
  expect(ids).toHaveLength(2);
  expect(await upsertAccountsForConnection(db, id, [{ externalId: 'uid-1', iban: 'NL00ABNA0000001234', name: 'ABN AMRO betaal', accountKind: 'current' }])).toEqual([ids[0]]);
  await db.update(accounts).set({ balanceCents: 181240, balanceAsOf: '2026-09-13T12:02:00.000Z' }).where(eq(accounts.id, ids[0]));
  await setAccountInBudget(db, ids[1], false);
  const [c] = await listConnections(db, now);
  expect(c).toMatchObject({ id, aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-03-12', status: 'active', lastSync: null, lastError: null });
  expect(c.accounts).toEqual([
    { id: ids[0], name: 'ABN AMRO betaal', ibanMasked: 'NL•• •••• 1234', iban: 'NL00ABNA0000001234', accountKind: 'current', inBudget: true, externalId: 'uid-1', balanceCents: 181240, balanceAsOf: '2026-09-13T12:02:00.000Z' },
    { id: ids[1], name: 'ABN AMRO spaar', ibanMasked: 'NL•• •••• 5678', iban: 'NL00ABNA0000005678', accountKind: 'savings', inBudget: false, externalId: 'uid-2', balanceCents: null, balanceAsOf: null },
  ]);
  await setConnectionStatus(db, id, 'error', 'timeout');
  expect((await listConnections(db, now))[0]).toMatchObject({ status: 'error', lastError: 'timeout' });
});

test('an account first seen in a CAMT import joins the connection by IBAN', async () => {
  const { db } = makeTestDb();
  const camt = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const id = await insertConnection(db, { aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-03-12', sessionIdRef: 'eb.session.1' });
  expect(await upsertAccountsForConnection(db, id, [{ externalId: 'uid-1', iban: 'NL00ABNA0000001234', name: 'ABN AMRO betaal', accountKind: 'current' }])).toEqual([camt]);
  const [a] = await db.select().from(accounts);
  expect([a.connectionId, a.externalId]).toEqual([id, 'uid-1']);
});

test('deleting a connection keeps its accounts and transactions', async () => {
  const { db } = makeTestDb();
  const id = await insertConnection(db, { aspspName: 'bunq', aspspCountry: 'NL', validUntil: '2026-09-16', sessionIdRef: 'eb.session.2' });
  const [acc] = await upsertAccountsForConnection(db, id, [{ externalId: 'uid-3', iban: 'NL00BUNQ0000009012', name: 'bunq', accountKind: 'current' }]);
  await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-09-12', amountCents: -500, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'x', source: 'enablebanking', dedupeHash: 'x', needsReview: 0, createdAt: 't' }]);
  await deleteConnection(db, id);
  expect(await listConnections(db, now)).toEqual([]);
  expect((await db.select().from(accounts))[0].connectionId).toBeNull();
  expect(await db.select().from(transactions)).toHaveLength(1);
});
