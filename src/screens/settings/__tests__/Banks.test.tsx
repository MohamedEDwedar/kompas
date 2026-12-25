import { render } from '@testing-library/react-native';
import { Banks } from '../Banks';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, bankConnections } from '@/data/schema';
import type { Db } from '@/data/db';
import { loadSettingsSnapshot } from '@/hooks/useSettingsData';
import { realBanksModel } from '@/hooks/settings/banks';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

beforeEach(() => {
  mockDb = makeTestDb().db;
  useSession.setState({ lang: 'en', theme: 'light', demo: true, state: null });
});

// The pixel gate can't see same-shape rows in the wrong order (controller ruling 3) — this pins
// prototype/parts/4c-extra-screens.html:132-134's connection order: ABN AMRO, bunq, then the CAMT import.
test('demo lists bank connections in the prototype order', async () => {
  const { getAllByText } = await render(withQueryClient(<Banks />));
  const names = getAllByText(/^(ABN AMRO|bunq|Imported statements)$/).map((el) => el.props.children);
  expect(names).toEqual(['ABN AMRO', 'bunq', 'Imported statements']);
});

// Closeout B: a real database never shows the demo banks.
test('outside demo an empty database shows "Nothing yet" and no demo banks', async () => {
  useSession.setState({ demo: false });
  const { findAllByText, queryByText } = await render(withQueryClient(<Banks />));
  expect(await findAllByText('Nothing yet')).toHaveLength(2); // summary line and the empty card
  expect(queryByText('ABN AMRO')).toBeNull();
  expect(queryByText('Imported statements')).toBeNull();
});

test('real sessions and CAMT-only accounts build the rows, statuses and summary (EN/AR)', async () => {
  await mockDb.insert(bankConnections).values([
    { id: 1, aspspName: 'ABN AMRO', sessionIdRef: 'a', validUntil: '2027-03-12T00:00:00.000Z', createdAt: 'x' },
    { id: 2, aspspName: 'bunq', sessionIdRef: 'b', validUntil: '2026-09-16T12:00:00.000Z', createdAt: 'x' },
    { id: 3, aspspName: 'ING', sessionIdRef: 'c', validUntil: '2026-01-01T00:00:00.000Z', createdAt: 'x', status: 'revoked' },
  ]);
  await mockDb.insert(accounts).values([
    { provider: 'abnamro', externalId: 'uid-1', iban: 'NL00ABNA0000000001', name: 'ABN AMRO betaal', createdAt: 'x', connectionId: 1 },
    { provider: 'abnamro', externalId: 'uid-2', iban: 'NL00ABNA0000000002', name: 'ABN AMRO spaar', createdAt: 'x', connectionId: 1 },
    { provider: 'bunq', externalId: 'uid-3', iban: 'NL00BUNQ0000000003', name: 'bunq', createdAt: 'x', connectionId: 2 },
    { provider: 'camt', iban: 'NL00INGB0000000004', name: 'Rekening •••• 0004', createdAt: 'x' },
  ]);

  const now = new Date('2026-09-13T12:00:00Z');
  const snap = await loadSettingsSnapshot(mockDb, now);
  const en = realBanksModel(snap, now, 'en');
  expect(en.summary).toBe('2 connections · 4 accounts');
  expect(en.connections.map((c) => [c.name, c.status?.label ?? null, c.status?.tone ?? null, c.sub, c.route])).toEqual([
    ['ABN AMRO', 'connected', 'fine', '2 accounts', '/settings/sources/banks/1'],
    ['bunq', 'expires in 3 days', 'tight', '1 account', '/settings/sources/banks/2'],
    ['Imported statements', null, null, '1 account · no connection', '/settings/sources/banks/imported'],
  ]);
  const ar = realBanksModel(snap, now, 'ar');
  expect(ar.connections[1].status?.label).toBe('ينتهي بعد ٣ أيام');
  expect(ar.connections[2].sub).toBe('حساب واحد · بلا ربط');
  // An expired session reads "expired", in the over tone.
  expect(realBanksModel(snap, new Date('2026-09-20T12:00:00Z'), 'en').connections[1].status).toEqual({ label: 'expired', tone: 'over' });
});
