import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Hub } from '../Hub';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, bankConnections, settings } from '@/data/schema';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
beforeEach(() => { mockDb = makeTestDb().db; });

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));

// Outside demo the values arrive with the snapshot query; every language's receipts value names Jumbo.
async function renderScreen(demo: boolean, lang: 'en' | 'nl' | 'ar' = 'en') {
  useSession.setState({ lang, demo, theme: 'light', themeMode: 'light' });
  const r = await render(withQueryClient(<Hub />));
  if (!demo) await waitFor(() => expect(r.getByText(/Jumbo/)).toBeTruthy());
  return r;
}

afterEach(() => {
  useSession.setState({ demo: false, lang: 'en' });
  mockPush.mockClear();
  mockBack.mockClear();
});

test('demo rows (Server, Telegram) are hidden outside demo mode', async () => {
  const { queryByText } = await renderScreen(false);
  expect(queryByText('Server')).toBeNull();
  expect(queryByText('Telegram')).toBeNull();
});

test('demo rows (Server, Telegram) show in demo mode', async () => {
  const { getByText } = await renderScreen(true);
  expect(getByText('Server')).toBeTruthy();
  expect(getByText('Telegram')).toBeTruthy();
});

test('rows render in the prototype order (Server first, About last)', async () => {
  const { getAllByText } = await renderScreen(true);
  const names = ['Server', 'Banks', 'Receipts', 'E-mail', 'AI', 'Import', 'Backup', 'Sharing', 'Telegram', 'Notifications', 'Language & theme', 'Diagnostics', 'About'];
  const escaped = names.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(names);
});

test('pressing a row navigates to its route', async () => {
  const { getByText } = await renderScreen(true);
  await fireEvent.press(getByText('Banks'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/banks');
});

test('back goes to Today', async () => {
  const { getByText } = await renderScreen(false);
  await fireEvent.press(getByText('Today'));
  expect(mockBack).toHaveBeenCalled();
});

// Closeout B: outside demo the values are what a real database holds, never the demo's.
describe('outside demo, values come from the real database', () => {
  const DEMO_VALUES = ['2 connections · 1 expiring', 'Lidl ✓, AH ✓, Jumbo –', 'Gmail · 12 senders', 'DeepSeek', 'last: today 14:02'];

  test('an empty database: not set up, the real defaults, the current language and theme', async () => {
    const { findByText, getAllByText, queryByText } = await renderScreen(false);
    expect(await findByText('Lidl –, AH –, Jumbo –')).toBeTruthy();
    expect(getAllByText('Nothing yet')).toHaveLength(5); // banks, e-mail, AI, backup, sharing
    expect(queryByText('quiet 22:00–07:00')).toBeTruthy();
    expect(queryByText('English, light')).toBeTruthy();
    for (const v of DEMO_VALUES) expect(queryByText(v)).toBeNull();
  });

  test('stored settings and a live bank session show through, in the session language', async () => {
    await mockDb.insert(settings).values([
      { key: 'notifications.quiet', value: JSON.stringify({ from: '23:00', to: '06:30' }), updatedAt: 'x' },
      { key: 'ai.default', value: JSON.stringify({ providerId: 'gemini', model: 'gemini-flash' }), updatedAt: 'x' },
      { key: 'backup.lastAt', value: JSON.stringify('2025-03-01T08:15:00.000Z'), updatedAt: 'x' },
    ]);
    await mockDb.insert(accounts).values({ provider: 'abnamro', externalId: 'uid-1', iban: 'NL00ABNA0123456789', name: 'ABN AMRO betaal', createdAt: 'x' });
    await mockDb.insert(bankConnections).values({ id: 1, aspspName: 'ABN AMRO', sessionIdRef: 's', validUntil: '2027-01-01T00:00:00.000Z', createdAt: 'x' });
    await mockDb.update(accounts).set({ connectionId: 1 }).where(require('drizzle-orm').eq(accounts.externalId, 'uid-1'));
    const { findByText, getByText } = await renderScreen(false, 'nl');
    await act(() => useSession.setState({ themeMode: 'dark' }));
    expect(await findByText('1 koppeling')).toBeTruthy();
    expect(getByText('stil 23:00–06:30')).toBeTruthy();
    expect(getByText('Google Gemini')).toBeTruthy();
    expect(getByText('laatste: 1 mrt 09:15')).toBeTruthy();
    expect(getByText('Nederlands, donker')).toBeTruthy();
  });

  test('Arabic composes the same values', async () => {
    const { findByText } = await renderScreen(false, 'ar');
    expect(await findByText('Lidl –، AH –، Jumbo –')).toBeTruthy();
    expect(await findByText('صامت ٢٢:٠٠–٠٧:٠٠')).toBeTruthy();
  });
});

test('demo keeps the prototype values', async () => {
  const { getByText } = await renderScreen(true);
  expect(getByText('2 connections · 1 expiring')).toBeTruthy();
  expect(getByText('Gmail · 12 senders')).toBeTruthy();
  expect(getByText('last: today 14:02')).toBeTruthy();
});
