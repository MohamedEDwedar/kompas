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

// Outside demo the values arrive with the snapshot query; the Notifications row (quiet hours, any language) shows once they are in.
async function renderScreen(demo: boolean, lang: 'en' | 'nl' | 'ar' = 'en') {
  useSession.setState({ lang, demo, theme: 'light', themeMode: 'light' });
  const r = await render(withQueryClient(<Hub />));
  if (!demo) await waitFor(() => expect(r.getAllByText(/22:00|٢٢:٠٠|23:00/).length).toBeGreaterThan(0));
  return r;
}

afterEach(() => {
  useSession.setState({ demo: false, lang: 'en' });
  mockPush.mockClear();
  mockBack.mockClear();
});

test('the Settings hub has eight rows in the order of the spec', async () => {
  const r = await renderScreen(true);
  const names = ['Sources', 'Assistant', 'Household', 'Notifications', 'Backup', 'Language', 'About', 'Diagnostics'];
  expect(r.getAllByText(new RegExp(`^(${names.join('|')})$`)).map((el) => el.children[0])).toEqual(names);
  for (const gone of ['Server', 'Telegram', 'Reset data', 'Banks', 'Language & theme']) expect(r.queryByText(gone)).toBeNull();
});

test('Sources opens the Sources hub, Household opens the household', async () => {
  const { getByText } = await renderScreen(true);
  await fireEvent.press(getByText('Sources'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
  await fireEvent.press(getByText('Household'));
  expect(mockPush).toHaveBeenCalledWith('/settings/household');
});

test('back goes back', async () => {
  const { getByText } = await renderScreen(false);
  await fireEvent.press(getByText('Back'));
  expect(mockBack).toHaveBeenCalled();
});

// Closeout B: outside demo the values are what a real database holds, never the demo's.
describe('outside demo, values come from the real database', () => {
  test('an empty database: nothing yet, the real defaults, the current language and theme', async () => {
    const { getAllByText, queryByText } = await renderScreen(false);
    await waitFor(() => expect(getAllByText('Nothing yet')).toHaveLength(4)); // sources, assistant, household, backup
    expect(queryByText('quiet 22:00–07:00')).toBeTruthy();
    expect(queryByText('English, light')).toBeTruthy();
    for (const v of ['4 connected', 'DeepSeek', 'last: today 14:02']) expect(queryByText(v)).toBeNull();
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
    expect(await findByText('1 verbonden')).toBeTruthy();
    expect(getByText('stil 23:00–06:30')).toBeTruthy();
    expect(getByText('Google Gemini')).toBeTruthy();
    expect(getByText('laatste: 1 mrt 09:15')).toBeTruthy();
    expect(getByText('Nederlands, donker')).toBeTruthy();
  });

  test('Arabic composes the same values', async () => {
    const { findByText } = await renderScreen(false, 'ar');
    expect(await findByText('صامت ٢٢:٠٠–٠٧:٠٠')).toBeTruthy();
  });
});

test('demo keeps the prototype values', async () => {
  const { getByText } = await renderScreen(true);
  expect(getByText('4 connected')).toBeTruthy();
  expect(getByText('DeepSeek')).toBeTruthy();
  expect(getByText('last: today 14:02')).toBeTruthy();
});
