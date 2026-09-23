import { render, act } from '@testing-library/react-native';
import { Appearance, Text } from 'react-native';
import { AppProviders } from '../AppProviders';
import { useSession } from '@/state/session';

// review fix-round-1: the Appearance 'system' listener (AppProviders.tsx) had no coverage. Split out of
// AppProviders.persisted.test.tsx (which covers usePersistedSettings) for the same reason `act` matters below —
// keeping the file focused made the root cause obvious instead of guessing at cross-file interference.
//
// Root cause found: `act(() => listener(...))` (sync) here calls useSession's zustand `set()` outside
// any pending React work — React logs "You called act(async () => ...) without await" and, worse, the
// NEXT test's render() in the same file then mounts without ever calling the (still-registered, cleared
// via mockClear) addChangeListenerSpy at all — reproduced with a trivial two-test file down to these two
// lines. `await act(async () => { listener(...); })` (matching the warning's own suggestion) fixes it.
jest.mock('expo-router', () => ({ useGlobalSearchParams: () => ({}), usePathname: () => '/' }));
jest.mock('@/data/db', () => ({ getDb: jest.fn(() => 'fake-db'), useDbReady: jest.fn(() => ({ ready: false })) })); // not this file's concern — keep usePersistedSettings a no-op
jest.mock('@/data/repos/settings', () => ({ getSetting: jest.fn() }));

const removeSpy = jest.fn();
const addChangeListenerSpy = jest.spyOn(Appearance, 'addChangeListener').mockReturnValue({ remove: removeSpy } as ReturnType<typeof Appearance.addChangeListener>);

function renderProviders() {
  return render(
    <AppProviders>
      <Text>child</Text> {/* eslint-disable-line design */}
    </AppProviders>,
  );
}

type ChangeListener = Parameters<typeof Appearance.addChangeListener>[0];
async function fireChange(listener: ChangeListener, colorScheme: 'light' | 'dark' | null) {
  await act(async () => { listener({ colorScheme } as Parameters<ChangeListener>[0]); });
}

beforeEach(() => {
  addChangeListenerSpy.mockClear();
  removeSpy.mockClear();
});

afterEach(() => {
  useSession.setState({ lang: 'en', theme: 'light', themeMode: 'light' });
});

test("an Appearance change is ignored when themeMode isn't 'system'", async () => {
  useSession.setState({ theme: 'light', themeMode: 'light' });
  await renderProviders();
  const listener = addChangeListenerSpy.mock.calls[0][0];
  await fireChange(listener, 'dark');
  expect(useSession.getState().theme).toBe('light'); // themeMode is 'light', not 'system': no-op
});

test("themeMode 'system' follows an Appearance change, and the listener is removed on unmount", async () => {
  useSession.setState({ theme: 'light', themeMode: 'system' });
  const { unmount } = await renderProviders();
  expect(addChangeListenerSpy).toHaveBeenCalledTimes(1);
  const listener = addChangeListenerSpy.mock.calls[0][0];

  await fireChange(listener, 'dark');
  expect(useSession.getState().theme).toBe('dark');

  await fireChange(listener, 'light');
  expect(useSession.getState().theme).toBe('light');

  expect(removeSpy).not.toHaveBeenCalled();
  await unmount(); // RNTL v14: unmount() is async too — the cleanup fires after it resolves
  expect(removeSpy).toHaveBeenCalledTimes(1);
});

test("themeMode 'system' resolves an 'unspecified'/null OS scheme to light (resolveScheme)", async () => {
  useSession.setState({ theme: 'dark', themeMode: 'system' });
  await renderProviders();
  const listener = addChangeListenerSpy.mock.calls[0][0];
  await fireChange(listener, null);
  expect(useSession.getState().theme).toBe('light');
});
