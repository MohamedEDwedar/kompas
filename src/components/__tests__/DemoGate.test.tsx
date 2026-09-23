import { render, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Text } from 'react-native';
import { DemoGate } from '../DemoGate';
import { useSession } from '@/state/session';

jest.mock('expo-router', () => ({ useGlobalSearchParams: () => ({}) }));
jest.mock('@/data/db', () => ({
  useDbReady: () => ({ ready: true }),
  getDb: () => ({}),
  dbNameFor: (demo: boolean) => (demo ? 'kompas-demo.db' : 'kompas.db'),
}));
// Each seed call hands back a promise the test resolves by hand, so "before the seed completes" is observable.
const mockSeeds: { state: string | null; resolve: () => void }[] = [];
jest.mock('@/data/demo/seed', () => ({
  seedDemo: (_db: unknown, state: string | null) => new Promise<void>((resolve) => { mockSeeds.push({ state, resolve }); }),
}));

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
      <DemoGate><Probe /></DemoGate>
    </QueryClientProvider>,
  );
}

beforeEach(() => { fetches = 0; mockSeeds.length = 0; useSession.setState({ demo: false, state: null }); });
afterAll(() => useSession.setState({ demo: false, state: null }));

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
