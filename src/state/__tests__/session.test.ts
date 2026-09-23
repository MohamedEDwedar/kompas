import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadPersistedDemo, persistDemo, sessionFromParams, useSession } from '../session';

test('parses lang, demo and state from URL params', () => {
  expect(sessionFromParams({ lang: 'ar', demo: '1', state: 'setup' })).toEqual({ lang: 'ar', demo: true, state: 'setup' });
});
test('state is per-route: a present-but-empty state= clears it, same as an absent one', () => {
  expect(sessionFromParams({ state: '' })).toEqual({ state: null });
  expect(sessionFromParams({ lang: 'nl' })).toEqual({ lang: 'nl', state: null });
});
test('ignores unknown lang and missing values, but state is still cleared (per-route)', () => {
  expect(sessionFromParams({ lang: 'xx' })).toEqual({ state: null });
});
test('store defaults to en, light, no demo', () => {
  const s = useSession.getState();
  expect([s.lang, s.theme, s.demo, s.state]).toEqual(['en', 'light', false, null]);
});
test('navigating from a state variant back to a route without ?state= clears it (root layout effect)', () => {
  const set = useSession.getState().set;
  set(sessionFromParams({ state: 'empty' }));
  expect(useSession.getState().state).toBe('empty');
  set(sessionFromParams({})); // back button pushes '/' — no ?state= param, unlike an in-app push
  expect(useSession.getState().state).toBeNull();
  useSession.setState({ state: null }); // leave the shared store clean for later tests/files
});

// Task 8's native demo toggle (Diagnostics screen): persistDemo() writes 'kompas.demo', loadPersistedDemo()
// reads it back into the store. jest-expo's default test platform is 'ios' (not 'web'), so both run their
// real (non-no-op) branch here.
describe('demo persistence (native)', () => {
  beforeEach(async () => { await AsyncStorage.clear(); useSession.setState({ demo: false }); });

  test('persistDemo writes kompas.demo; loadPersistedDemo reads it back into the store', async () => {
    await persistDemo(true);
    expect(await AsyncStorage.getItem('kompas.demo')).toBe('1');
    useSession.setState({ demo: false }); // simulate a fresh app launch's default before the read resolves
    await loadPersistedDemo();
    expect(useSession.getState().demo).toBe(true);
  });

  test('persistDemo(false) round-trips to false', async () => {
    await persistDemo(false);
    expect(await AsyncStorage.getItem('kompas.demo')).toBe('0');
    useSession.setState({ demo: true });
    await loadPersistedDemo();
    expect(useSession.getState().demo).toBe(false);
  });

  // The persisted-flag read can fail (storage unavailable, corrupted): demoKnown must still flip to true, or
  // DemoGate would render nothing forever. demo keeps its in-memory default.
  test('a throwing AsyncStorage.getItem still resolves demoKnown, leaving demo at its default', async () => {
    useSession.setState({ demo: false, demoKnown: false });
    const read = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage unavailable'));
    try {
      await loadPersistedDemo();
      expect(read).toHaveBeenCalledWith('kompas.demo');
      expect(useSession.getState().demoKnown).toBe(true);
      expect(useSession.getState().demo).toBe(false);
    } finally {
      read.mockRestore();
    }
  });

  test('a throwing AsyncStorage.setItem does not reject persistDemo', async () => {
    const write = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    try {
      await expect(persistDemo(true)).resolves.toBeUndefined();
    } finally {
      write.mockRestore();
    }
  });

  test('loadPersistedDemo is a no-op when nothing was ever persisted', async () => {
    useSession.setState({ demo: true });
    await loadPersistedDemo();
    expect(useSession.getState().demo).toBe(true); // untouched: no stored key to override it
  });
});
