import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { DemoGate } from '../DemoGate';
import { useSession } from '@/state/session';
import { useDbReady } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';

jest.mock('expo-router', () => ({ useGlobalSearchParams: () => ({}) }));
jest.mock('@/data/db', () => ({ getDb: jest.fn(() => ({})), useDbReady: jest.fn() }));
jest.mock('@/data/demo/seed', () => ({ seedDemo: jest.fn() }));

const mockUseDbReady = useDbReady as jest.Mock;
const mockSeedDemo = seedDemo as jest.Mock;

// Task 8 fix-round-1 (review of 2b0cd7a): on a native relaunch with a persisted demo=true, the real db
// (kompas.db) can report ready via useDbReady() before the async AsyncStorage read (loadPersistedDemo,
// src/state/session.ts) resolves and flips `demo`/`demoKnown`. Without gating on `demoKnown`, DemoGate
// would render the real (possibly empty) dataset, then blank while it re-keys to kompas-demo.db, then
// the demo dataset — the flash the brief asked to prevent.
beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ demo: false, demoKnown: false, state: null });
  mockUseDbReady.mockReturnValue({ ready: true, error: undefined }); // the real db is ready first
});

test('nothing renders — not even the real dataset — before demoKnown is true', async () => {
  const { queryByText } = await render(<DemoGate><Text>REAL CONTENT</Text></DemoGate>); // eslint-disable-line design
  expect(queryByText('REAL CONTENT')).toBeNull();
});

test('once the persisted flag resolves to demo=true, children stay hidden until the demo seed completes', async () => {
  let resolveSeed!: () => void;
  mockSeedDemo.mockReturnValue(new Promise<void>((res) => { resolveSeed = res; }));

  const { queryByText } = await render(<DemoGate><Text>DEMO CONTENT</Text></DemoGate>); // eslint-disable-line design
  expect(queryByText('DEMO CONTENT')).toBeNull();

  // Simulates loadPersistedDemo() resolving (AsyncStorage returned 'true' after a delay): demoKnown and
  // demo flip together, same as its `set({ demo: raw === '1' })` then, in `finally`, `set({ demoKnown:
  // true })`.
  await act(async () => { useSession.setState({ demoKnown: true, demo: true }); });
  expect(mockSeedDemo).toHaveBeenCalled();
  expect(queryByText('DEMO CONTENT')).toBeNull(); // seed still in flight — nothing renders yet

  await act(async () => { resolveSeed(); await Promise.resolve(); });
  expect(queryByText('DEMO CONTENT')).toBeTruthy();
});
