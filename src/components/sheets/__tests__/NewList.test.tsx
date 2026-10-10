import { act, fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { openLists } from '@/data/repos/shopping';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { settleQueries } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { storeDb } from '@/test-utils/storeFixture';
import { autoListName } from '@/services/shopping/listName';
import { t } from '@/i18n';
import { Sheet } from '../../Sheet';
import { NewList } from '../NewList';

// Shopping list Task 15 fix round: Sheet/NewList. Defaults by rhythm, the usual grocers preselected, Create writes the
// list for the current period and opens it.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-20T10:00:00Z')) };
});

beforeEach(() => {
  mockPush.mockClear();
  useSession.setState({ lang: 'en', demo: true, state: null });
  useOverlay.setState({ sheet: { id: 'new-list' }, toast: null });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 30)); });
async function renderSheet() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const r = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><NewList /></Sheet>)}</QueryClientProvider>);
  await settleQueries(client);
  return r;
}
async function seedStores(keys: [string, string, number][]) {
  const s = await storeDb();
  mockDb = s.db;
  for (const [key, name] of keys) await s.rule(key, name, 'boodschappen');
  let day = 12;
  for (const [key, , cents] of keys) await s.bank(key, `2026-09-${String(day--).padStart(2, '0')}`, -cents);
  useSession.setState({ demo: false });
  return s;
}

test('the demo sheet: the week default, the note, the three grocers, Create opens the list', async () => {
  const r = await renderSheet();
  expect(r.getByDisplayValue('Weekly 7–13 Sep')).toBeTruthy();
  expect(r.getByText('A week list runs Monday to Sunday and renews by itself. Unticked items carry over.')).toBeTruthy();
  for (const n of ['Albert Heijn', 'Lidl', 'Jumbo']) expect(r.getByText(n)).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Day')); });
  expect(r.getByDisplayValue('Daily 13 Sep')).toBeTruthy();
  expect(r.queryByText(/A week list runs/)).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Create list')); });
  await settle();
  expect(mockPush).toHaveBeenCalledWith('/shopping/lists/1');
});

test('real data: an emptied name falls back to the auto name of the period; a typed name is kept', async () => {
  const s = await seedStores([['albert heijn', 'Albert Heijn', 5000]]);
  const r = await renderSheet();
  await act(async () => { fireEvent.changeText(r.getByDisplayValue('Weekly 14–20 Sep'), '  '); });
  await act(async () => { fireEvent.press(r.getByText('Create list')); });
  await settle();
  expect((await openLists(s.db)).map((l) => [l.name, l.startsOn])).toEqual([['Weekly 14–20 Sep', '2026-09-14']]);
});

test('real data: Create makes the chosen list in the chosen stores and opens it', async () => {
  const s = await seedStores([['name:ALBERT HEIJN', 'Albert Heijn', 6742], ['name:LIDL', 'Lidl', 4000], ['name:JUMBO', 'Jumbo', 3000], ['name:PLUS', 'Plus', 2000]]);
  const r = await renderSheet();
  await act(async () => { fireEvent.press(r.getByText('Plus')); }); // the fourth, off by default: now on
  await act(async () => { fireEvent.press(r.getByText('Lidl')); }); // off
  await act(async () => { fireEvent.press(r.getByText('Month')); });
  await act(async () => { fireEvent.changeText(r.getByDisplayValue('Monthly Sep'), 'Voorraad'); });
  await act(async () => { fireEvent.press(r.getByText('Create list')); });
  await settle();
  const [l] = await openLists(s.db);
  expect([l.name, l.rhythm, l.startsOn, l.endsOn, l.storeKeys]).toEqual(['Voorraad', 'month', '2026-09-01', '2026-09-30', ['ah', 'jumbo', 'plus']]);
  expect(mockPush).toHaveBeenCalledWith(`/shopping/lists/${l.id}`);
});

test('the defaults preselect the usual three stores', async () => {
  const s = await seedStores([['name:A', 'A', 4000], ['name:B', 'B', 3000], ['name:C', 'C', 2000], ['name:D', 'D', 1000]]);
  const r = await renderSheet();
  await act(async () => { fireEvent.press(r.getByText('Create list')); });
  await settle();
  expect((await openLists(s.db))[0].storeKeys).toEqual(['name:A', 'name:B', 'name:C']);
});

test('real data: a merchant that is a chain is saved as its price store, two merchants of one chain once, another store by its key', async () => {
  const s = await seedStores([['name:ah - jan linders', 'AH - Jan Linders', 6000], ['name:albert heijn', 'Albert Heijn', 5000], ['name:oost-west supermarkt b', 'Oost-West Supermarkt B', 4000]]);
  const r = await renderSheet();
  await act(async () => { fireEvent.press(r.getByText('Create list')); });
  await settle();
  expect((await openLists(s.db))[0].storeKeys).toEqual(['ah', 'name:oost-west supermarkt b']);
});

test('the suggested name follows the app language and the Repeats choice', async () => {
  for (const lang of ['nl', 'ar'] as const) {
    useSession.setState({ lang });
    const r = await renderSheet();
    expect(r.getByDisplayValue(autoListName('week', '2026-09-07', '2026-09-13', lang))).toBeTruthy();
    if (lang === 'nl') {
      await act(async () => { fireEvent.press(r.getByText(t('day', lang))); });
      expect(r.getByDisplayValue('Dagelijks 13 sep')).toBeTruthy();
    }
    r.unmount();
  }
  expect(autoListName('week', '2026-09-07', '2026-09-13', 'nl')).toBe('Wekelijks 7–13 sep');
});
