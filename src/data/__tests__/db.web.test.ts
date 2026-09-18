import { renderHook, act } from '@testing-library/react-native';
import { useSession } from '@/state/session';

// sql.js and the wasm asset need a real browser/wasm runtime, so the load path is mocked with a deferred promise
// under manual control; this test targets useDbReady's own retry/cancellation bookkeeping, not sql.js itself.
jest.mock('expo-asset', () => ({
  Asset: { fromModule: () => ({ downloadAsync: () => Promise.resolve(), uri: 'mock://wasm' }) },
}));
jest.mock('sql.js/dist/sql-wasm.wasm', () => 1, { virtual: true });

let mockDeferred: { resolve: (v: unknown) => void; reject: (e: unknown) => void };
jest.mock('sql.js', () => ({
  __esModule: true,
  default: jest.fn(() => new Promise((resolve, reject) => { mockDeferred = { resolve, reject }; })),
}));

import { useDbReady } from '../db.web';

const fakeSql = () => ({ Database: class { run() {} } });

test('useDbReady clears a stale error on name change and retries a failed load', async () => {
  useSession.setState({ demo: true }); // name: 'kompas-demo.db'
  const { result } = await renderHook(() => useDbReady());
  await act(async () => { mockDeferred.reject(new Error('boom')); });
  expect(result.current.error).toBeDefined();
  expect(result.current.ready).toBe(false);

  // Switching name must clear the previous name's error/ready immediately, before the new load settles.
  await act(async () => { useSession.setState({ demo: false }); }); // name: 'kompas.db'
  expect(result.current.error).toBeUndefined();
  expect(result.current.ready).toBe(false);

  await act(async () => { mockDeferred.resolve(fakeSql()); });
  expect(result.current.ready).toBe(true);
  expect(result.current.error).toBeUndefined();

  // Switching back to the name whose load rejected earlier must retry rather than reuse the rejected promise.
  await act(async () => { useSession.setState({ demo: true }); });
  expect(result.current.ready).toBe(false);
  await act(async () => { mockDeferred.resolve(fakeSql()); });
  expect(result.current.ready).toBe(true);
  expect(result.current.error).toBeUndefined();
});
