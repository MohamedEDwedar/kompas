import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadPersistedDemo, persistDemo, sessionFromParams, sessionPatch, useSession } from '../session';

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
// The store's initial state (not getState(): other tests in this file leave demo/state changed, and the
// order is randomised under `jest --randomize`).
test('store defaults to en, light, no demo', () => {
  const s = useSession.getInitialState();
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
    // The async-storage jest mock's methods are already jest.fn()s: queue one rejection on it rather than
    // spyOn + mockRestore, which would wipe the mock's own in-memory implementation for later tests.
    const read = AsyncStorage.getItem as jest.Mock;
    read.mockRejectedValueOnce(new Error('storage unavailable'));
    await loadPersistedDemo();
    expect(read).toHaveBeenLastCalledWith('kompas.demo');
    expect(useSession.getState().demoKnown).toBe(true);
    expect(useSession.getState().demo).toBe(false);
  });

  test('a throwing AsyncStorage.setItem does not reject persistDemo', async () => {
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
    await expect(persistDemo(true)).resolves.toBeUndefined();
  });

  test('loadPersistedDemo is a no-op when nothing was ever persisted', async () => {
    useSession.setState({ demo: true });
    await loadPersistedDemo();
    expect(useSession.getState().demo).toBe(true); // untouched: no stored key to override it
  });
});

// Closeout C: the ?state= overlays belong to the demo dataset and never apply to a real database.
test('sessionPatch keeps ?state= only in demo', () => {
  expect(sessionPatch({ state: 'payday' }, false)).toEqual({ state: null });
  expect(sessionPatch({ state: 'payday' }, true)).toEqual({ state: 'payday' });
  expect(sessionPatch({ demo: '1', state: 'setup' }, false)).toEqual({ demo: true, state: 'setup' });
});
