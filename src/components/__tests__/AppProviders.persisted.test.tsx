// usePersistedSettings coverage (D3 task-3). Split from AppProviders.test.tsx at D3 integration: that
// file is main's Shell suite (D1), which mocks expo-router differently.
import { render, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AppProviders } from '../AppProviders';
import { useSession } from '@/state/session';
import { useDbReady } from '@/data/db';
import { getSetting } from '@/data/repos/settings';

// review fix-round-1: usePersistedSettings() (AppProviders.tsx) had no coverage — this file exercises it
// directly, mocking only the db layer (getDb/useDbReady/getSetting) and the URL params AppProviders reads
// via useGlobalSearchParams. The Appearance 'system' listener has its own file
// (AppProviders.appearance.test.tsx, kept separate as an organisational split, not a workaround — see its
// header comment for the actual bug that was found: calling a captured Appearance listener synchronously
// via act() rather than `await act(async () => ...)` left the NEXT test's render() unable to observe any
// further Appearance.addChangeListener calls in the same file).
let mockParams: Record<string, string | undefined> = {};
jest.mock('expo-router', () => ({ useGlobalSearchParams: () => mockParams, usePathname: () => '/' }));
jest.mock('@/data/db', () => ({ getDb: jest.fn(() => 'fake-db'), useDbReady: jest.fn() }));
jest.mock('@/data/repos/settings', () => ({ getSetting: jest.fn() }));
const mockUseDbReady = useDbReady as unknown as jest.Mock;
const mockGetSetting = getSetting as unknown as jest.Mock;

function renderProviders() {
  return render(
    <AppProviders>
      <Text>child</Text> {/* eslint-disable-line design */}
    </AppProviders>,
  );
}

beforeEach(() => {
  mockParams = {};
  mockUseDbReady.mockReset().mockReturnValue({ ready: true });
  mockGetSetting.mockReset().mockResolvedValue(null);
  useSession.setState({ lang: 'en', theme: 'light', themeMode: 'light' });
});

afterEach(() => {
  useSession.setState({ lang: 'en', theme: 'light', themeMode: 'light' });
});

test('a stored lang/themeMode is applied on start when no URL param set them', async () => {
  mockGetSetting.mockImplementation((_db: unknown, key: string) => {
    if (key === 'lang') return Promise.resolve('nl');
    if (key === 'themeMode') return Promise.resolve('dark');
    return Promise.resolve(null);
  });
  await renderProviders();
  await waitFor(() => {
    expect(useSession.getState().lang).toBe('nl');
    expect(useSession.getState().themeMode).toBe('dark');
    expect(useSession.getState().theme).toBe('dark');
  });
});

test('nothing loads while the db is not ready yet', async () => {
  mockUseDbReady.mockReturnValue({ ready: false });
  mockGetSetting.mockResolvedValue('nl');
  await renderProviders();
  expect(mockGetSetting).not.toHaveBeenCalled();
  expect(useSession.getState().lang).toBe('en'); // untouched
});

test('a URL lang param wins over the stored value', async () => {
  mockParams = { lang: 'ar' }; // a real gate/app URL always carries this once RootLayout applies it
  mockGetSetting.mockImplementation((_db: unknown, key: string) => (key === 'lang' ? Promise.resolve('nl') : Promise.resolve(null)));
  await renderProviders();
  expect(mockGetSetting).not.toHaveBeenCalledWith('fake-db', 'lang');
  expect(useSession.getState().lang).toBe('en'); // untouched — the stored 'nl' never applied (URL wins)
});

test('a URL theme param wins over the stored themeMode', async () => {
  mockParams = { theme: 'dark' };
  mockGetSetting.mockImplementation((_db: unknown, key: string) => (key === 'themeMode' ? Promise.resolve('system') : Promise.resolve(null)));
  await renderProviders();
  expect(mockGetSetting).not.toHaveBeenCalledWith('fake-db', 'themeMode');
  expect(useSession.getState().themeMode).toBe('light'); // untouched — the stored 'system' never applied
});
