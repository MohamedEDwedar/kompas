import { render, act, fireEvent } from '@testing-library/react-native';
import { __setPlatformForTests } from '@/platform/registry';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Text } from 'react-native';
import { DbGate } from '../DbGate';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadPersistedDemo, useSession } from '@/state/session';

jest.mock('expo-router', () => ({ useGlobalSearchParams: () => ({}) }));
let mockDbError: Error | undefined;
jest.mock('@/data/db', () => ({
  useDbReady: () => (mockDbError ? { ready: false, error: mockDbError } : { ready: true }),
  getDb: () => ({}),
  dbNameFor: (demo: boolean) => (demo ? 'kompas-demo.db' : 'kompas.db'),
}));
// Each seed call hands back a promise the test resolves by hand, so "before the seed completes" is observable.
const mockSeeds: { state: string | null; resolve: () => void }[] = [];
jest.mock('@/data/demo/seed', () => ({
  seedDemo: (_db: unknown, state: string | null) =>
    new Promise<void>((resolve) => mockSeeds.push({ state, resolve })),
}));

// The real database's taxonomy seed (Phase 1): observable per call, resolved immediately.
const mockTaxonomySeeds: unknown[] = [];
jest.mock('@/data/seed', () => ({
  seedTaxonomy: (db: unknown) => { mockTaxonomySeeds.push(db); return Promise.resolve({ categories: 0 }); },
}));

// Phase 5: the sync orchestrator is started on open and on return to the foreground (outside demo).
const mockSyncs: string[] = [];
jest.mock('@/services/sync/appSync', () => ({ runAppSync: async (t: string) => { mockSyncs.push(t); return { steps: [] }; }, setSyncInvalidate: () => {} }));

let fetches = 0;
function Probe() {
  const { data } = useQuery({ queryKey: ['probe'], queryFn: async () => ++fetches });
  return <Text>{`fetch ${data ?? '-'}`}</Text>; // eslint-disable-line design
}

function renderGate() {
  // Same staleTime as AppProviders: without a reset after the seed the cached result would be reused.
  // gcTime Infinity only keeps jest from waiting on react-query's garbage-collection timer.
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, gcTime: Infinity, retry: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <DbGate><Probe /></DbGate>
    </QueryClientProvider>,
  );
}

// demoKnown: the native persisted demo flag is resolved (D3 task-8); every case below except the last
// two starts from that settled state.
beforeEach(() => { mockDbError = undefined; fetches = 0; mockSeeds.length = 0; mockTaxonomySeeds.length = 0; mockSyncs.length = 0; useSession.setState({ demo: false, demoKnown: true, state: null }); });
afterAll(() => useSession.setState({ demo: false, demoKnown: true, state: null }));

test('switching demo on renders nothing until that seed completes, then queries refetch', async () => {
  const { findByText, queryByText } = await renderGate();
  await findByText('fetch 1');

  await act(async () => useSession.setState({ demo: true }));
  expect(queryByText(/^fetch/)).toBeNull();
  expect(mockSeeds.map((s) => s.state)).toEqual([null]);

  await act(async () => mockSeeds[0].resolve());
  await findByText('fetch 2');
});

test('a new ?state= hides the old dataset until its own seed completes', async () => {
  useSession.setState({ demo: true });
  const { findByText, queryByText } = await renderGate();
  await act(async () => mockSeeds[0].resolve());
  await findByText('fetch 1');

  await act(async () => useSession.setState({ state: 'empty' }));
  expect(queryByText(/^fetch/)).toBeNull();
  await act(async () => mockSeeds[mockSeeds.length - 1].resolve());
  await findByText('fetch 2');
});

// D3 task-8 fix-round-1: on a native relaunch with a persisted demo=true, the real db can report ready
// before the async AsyncStorage read (loadPersistedDemo, src/state/session.ts) resolves and flips
// `demo`/`demoKnown`. Without gating on `demoKnown`, DbGate would render the real (possibly empty)
// dataset, then blank while it re-keys to kompas-demo.db, then the demo dataset.
test('nothing renders — not even the real dataset — before demoKnown is true', async () => {
  useSession.setState({ demoKnown: false });
  const { queryByText } = await renderGate();
  expect(queryByText(/^fetch/)).toBeNull();
  expect(mockSeeds).toHaveLength(0);
});

test('once the persisted flag resolves to demo=true, children stay hidden until the demo seed completes', async () => {
  useSession.setState({ demoKnown: false });
  const { findByText, queryByText } = await renderGate();
  expect(queryByText(/^fetch/)).toBeNull();

  // loadPersistedDemo(): `set({ demo })`, then in `finally` `set({ demoKnown: true })`.
  await act(async () => useSession.setState({ demoKnown: true, demo: true }));
  expect(mockSeeds.map((s) => s.state)).toEqual([null]);
  expect(queryByText(/^fetch/)).toBeNull(); // seed still in flight

  await act(async () => mockSeeds[0].resolve());
  await findByText('fetch 1');
});

// The native persisted-flag read throwing (storage unavailable) must not leave DbGate blank forever:
// loadPersistedDemo's `finally` sets demoKnown, so the real dataset renders with no demo seed.
test('a throwing AsyncStorage read still lets DbGate render the real dataset', async () => {
  useSession.setState({ demoKnown: false });
  // One queued rejection on the async-storage mock's own jest.fn (no spyOn/mockRestore, which would wipe it).
  (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('storage unavailable'));
  const { findByText, queryByText } = await renderGate();
  expect(queryByText(/^fetch/)).toBeNull();
  await act(async () => { await loadPersistedDemo(); });
  await findByText('fetch 1');
  expect(mockSeeds).toHaveLength(0);
  expect(useSession.getState().demo).toBe(false);
});

// Phase 1: a real database gets the seed taxonomy and merchant rules once it is ready; the demo db keeps the
// fixture's own categories. The real dataset still renders at once (the seed only adds reference rows).
test('a real database is seeded with the taxonomy; the demo database is not', async () => {
  const { findByText } = await renderGate();
  await findByText('fetch 1');
  expect(mockTaxonomySeeds).toHaveLength(1);
  await act(async () => useSession.setState({ demo: true }));
  await act(async () => mockSeeds[0].resolve());
  expect(mockTaxonomySeeds).toHaveLength(1);
});

test('a real database syncs after the taxonomy seed and again whenever the app comes back; demo never syncs', async () => {
  const listeners: ((s: string) => void)[] = [];
  const spy = jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation((...a: unknown[]) => { listeners.push(a[1] as (s: string) => void); return { remove: () => {} }; });
  const { findByText } = await renderGate();
  await findByText('fetch 1');
  await act(async () => {});
  expect(mockSyncs).toEqual(['open']);
  await act(async () => listeners.forEach((l) => l('active')));
  expect(mockSyncs).toEqual(['open', 'foreground']);
  spy.mockRestore();
  mockSyncs.length = 0;
  await act(async () => useSession.setState({ demo: true }));
  await act(async () => mockSeeds[0]?.resolve());
  expect(mockSyncs).toEqual([]);
});

// U15: a database that will not open shows the themed error view with Try again, not a bare English message.
test('a database error shows the translated error view; Try again reloads the app', async () => {
  const reload = jest.fn(async () => undefined);
  __setPlatformForTests({ appReload: { reload } });
  mockDbError = new Error('no such table: settings');
  useSession.setState({ lang: 'nl' });
  const { getByTestId, getByText, queryByText } = await renderGate();
  expect(getByTestId('db-error')).toBeTruthy();
  expect(getByText('Er ging iets mis')).toBeTruthy();
  expect(queryByText(/no such table/)).toBeNull(); // the log has it; the screen does not print SQL
  await fireEvent.press(getByText('Opnieuw proberen'));
  expect(reload).toHaveBeenCalledTimes(1);
  __setPlatformForTests();
  useSession.setState({ lang: 'en' });
});
