// motion.ts reads the OS flag once, at module load, so each case loads a fresh module graph (react-native,
// motion.ts and the testing library together, so they share one React) after stubbing that flag.
type RTL = typeof import('@testing-library/react-native/pure');
function loadWith(reduced: boolean) {
  let mod!: typeof import('../motion');
  let rtl!: RTL;
  let query!: jest.SpyInstance;
  let subscribe!: jest.SpyInstance;
  const handlers: ((v: boolean) => void)[] = [];
  jest.isolateModules(() => {
    const { AccessibilityInfo } = require('react-native') as typeof import('react-native');
    query = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
    subscribe = jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, fn: (v: boolean) => void) => {
      handlers.push(fn);
      return { remove: () => {} };
    }) as never);
    // jest-expo's AccessibilityInfo mock object survives isolateModules, so the spies are shared across
    // cases: count this module load's calls only.
    query.mockClear();
    subscribe.mockClear();
    mod = require('../motion');
    rtl = require('@testing-library/react-native/pure'); // pure: no auto-cleanup hooks registered mid-test
  });
  return { useDur: mod.useDur, rtl, query, subscribe, handlers };
}

afterEach(() => jest.restoreAllMocks());

test('useDur returns the prototype --dur-* token in ms', async () => {
  const { useDur, rtl } = loadWith(false);
  const { result } = await rtl.renderHook(() => [useDur('row'), useDur('sheet'), useDur('hero')]);
  expect(result.current).toEqual([180, 220, 300]);
});

test('useDur is 0 while the OS asks for reduced motion (prefers-reduced-motion block)', async () => {
  const { useDur, rtl } = loadWith(true);
  const { result } = await rtl.renderHook(() => useDur('row'));
  await rtl.waitFor(() => expect(result.current).toBe(0));
});

test('one OS query and one subscription for the whole app, and a change reaches every user', async () => {
  const { useDur, rtl, query, subscribe, handlers } = loadWith(false);
  // react-native's own modules may query the flag too, so count what mounting more users adds: nothing.
  const queries = query.mock.calls.length;
  const subs = subscribe.mock.calls.filter(([name]) => name === 'reduceMotionChanged').length;
  expect(subs).toBe(1);
  const { result } = await rtl.renderHook(() => [useDur('row'), useDur('sheet')]);
  await rtl.renderHook(() => useDur('hero'));
  expect(query.mock.calls.length).toBe(queries);
  expect(subscribe.mock.calls.filter(([name]) => name === 'reduceMotionChanged').length).toBe(1);
  await rtl.act(async () => handlers[0](true));
  expect(result.current).toEqual([0, 0]);
});
