import type { ReactNode } from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { pairDecision, resolveStore, setAlias } from '@/data/repos/stores';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { settleQueries } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { NOW, storeDb } from '@/test-utils/storeFixture';
import { storeDetail } from '@/services/stores/queries';
import { Sheet } from '../../Sheet';
import { StoreMerge } from '../StoreMerge';
import { StoreRename } from '../StoreRename';
import { StoreSplit } from '../StoreSplit';

// Winkels Task 9 (stores spec §3.3): rename, merge and split a store. The owner's choice is written as theirs and
// refreshes the list and the store only.
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-20T10:00:00Z')) };
});

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'en', demo: true, state: null });
  useOverlay.setState({ sheet: { id: 'store-rename' }, toast: null });
});
afterEach(() => useOverlay.getState().hideToast()); // its 2.5 s timer
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 30)); });
async function renderSheet(node: ReactNode) {
  const r = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)}</QueryClientProvider>);
  await settleQueries(client);
  return r;
}
const refreshed = (spy: jest.SpyInstance) => spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey)).sort();

test.each([
  ['en', 'Rename', 'Merge with…', 'Split names', 'Save', 'Split'],
  ['nl', 'Naam wijzigen', 'Samenvoegen met…', 'Namen splitsen', 'Opslaan', 'Splitsen'],
  ['ar', 'تغيير الاسم', 'دمج مع…', 'فصل الأسماء', 'حفظ', 'فصل'],
] as [Lang, string, string, string, string, string][])('the three sheets in %s (demo: Albert Heijn)', async (lang, rename, merge, split, save, splitBtn) => {
  useSession.setState({ lang });
  let r = await renderSheet(<StoreRename />);
  expect(r.getByText(rename)).toBeTruthy();
  expect(r.getByDisplayValue('Albert Heijn')).toBeTruthy();
  expect(r.getByText(save)).toBeTruthy();
  await r.unmount();
  r = await renderSheet(<StoreMerge />);
  expect(r.getByText(merge)).toBeTruthy();
  expect(r.getAllByTestId('store-merge-row').length).toBe(7); // every other demo store
  expect(r.queryByText(/^⁨?Albert Heijn⁩?$/)).toBeNull();
  await r.unmount();
  r = await renderSheet(<StoreSplit />);
  expect(r.getByText(split)).toBeTruthy();
  expect(r.getAllByRole('checkbox')).toHaveLength(3);
  expect(r.getByText(splitBtn)).toBeTruthy();
});

test('Save waits for a name; the demo saves nothing and closes', async () => {
  const r = await renderSheet(<StoreRename />);
  await fireEvent.changeText(r.getByDisplayValue('Albert Heijn'), '   ');
  expect(r.getByRole('button', { name: 'Save' })).toBeDisabled();
  await fireEvent.press(r.getByText('Save'));
  expect(useOverlay.getState().sheet).not.toBeNull();
  await fireEvent.changeText(r.getByDisplayValue('   '), 'AH');
  expect(r.queryByRole('button', { name: 'Save', disabled: true })).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Name saved');
});

async function twoShops() {
  const s = await storeDb();
  mockDb = s.db;
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await s.rule('name:AH XL', 'AH XL', 'boodschappen');
  await s.rule('name:LIDL', 'Lidl', 'boodschappen');
  await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await s.bank('name:AH XL', '2026-09-10', -1200);
  await s.bank('name:LIDL', '2026-09-11', -3418);
  useSession.setState({ demo: false });
  return s;
}

test('rename a real store: the owner\'s name, the list and the store refreshed', async () => {
  const s = await twoShops();
  const spy = jest.spyOn(client, 'invalidateQueries');
  const r = await renderSheet(<StoreRename storeKey="name:LIDL" name="Lidl" />);
  await fireEvent.changeText(r.getByDisplayValue('Lidl'), 'Lidl Veghel');
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  await settle();
  expect((await storeDetail(s.db, 'name:LIDL', { cycle: { start: '2026-08-24', end: '2026-09-23' }, today: '2026-09-20' }))).toMatchObject({ name: 'Lidl Veghel', nameSource: 'manual' });
  expect(useOverlay.getState().sheet).toBeNull();
  expect(refreshed(spy)).toEqual(['["changed"]', '["listDetail"]', '["listPrices"]', '["money"]', '["moneyProducts"]', '["moneyShops"]', '["productPrices"]', '["store","name:LIDL"]', '["stores"]']);
});

test('merge: the search filters the other stores; choosing one asks, and Merge joins it for good', async () => {
  const s = await twoShops();
  const spy = jest.spyOn(client, 'invalidateQueries');
  const r = await renderSheet(<StoreMerge storeKey="name:ALBERT HEIJN" name="Albert Heijn" />);
  expect(r.getAllByTestId('store-merge-row')).toHaveLength(2);
  await fireEvent.changeText(r.getByPlaceholderText('Search a shop'), 'xl');
  await settle();
  expect(r.getAllByTestId('store-merge-row')).toHaveLength(1);
  await act(async () => { fireEvent.press(r.getByText('AH XL')); });
  expect(r.getByText('Merge ⁨AH XL⁩ with ⁨Albert Heijn⁩?')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Merge')); });
  await settle();
  expect(await resolveStore(s.db, 'name:AH XL')).toBe('name:ALBERT HEIJN');
  expect(await pairDecision(s.db, 'name:AH XL', 'name:ALBERT HEIJN')).toMatchObject({ same: true, source: 'manual' });
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Shops merged');
  expect(refreshed(spy)).toEqual(['["changed"]', '["listDetail"]', '["listPrices"]', '["money"]', '["moneyProducts"]', '["moneyShops"]', '["productPrices"]', '["store","name:ALBERT HEIJN"]', '["stores"]']);
});

test('merge: Cancel goes back to the list', async () => {
  await twoShops();
  const r = await renderSheet(<StoreMerge storeKey="name:ALBERT HEIJN" name="Albert Heijn" />);
  await act(async () => { fireEvent.press(r.getByText('Lidl')); });
  await act(async () => { fireEvent.press(r.getByText('Cancel')); });
  expect(r.getAllByTestId('store-merge-row')).toHaveLength(2);
});

test('split: Split waits for a tick; the ticked name is its own store again', async () => {
  const s = await twoShops();
  await setAlias(s.db, 'name:AH XL', 'name:ALBERT HEIJN', 'ai', 0.9, NOW);
  const spy = jest.spyOn(client, 'invalidateQueries');
  const r = await renderSheet(<StoreSplit storeKey="name:ALBERT HEIJN" />);
  expect(r.getByRole('button', { name: 'Split' })).toBeDisabled();
  expect(r.getByText('AI 90 %')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByRole('checkbox')); });
  expect(r.getByRole('checkbox')).toBeChecked();
  await act(async () => { fireEvent.press(r.getByText('Split')); });
  await settle();
  expect(await resolveStore(s.db, 'name:AH XL')).toBe('name:AH XL');
  expect(await pairDecision(s.db, 'name:AH XL', 'name:ALBERT HEIJN')).toMatchObject({ same: false, source: 'manual' });
  expect(useOverlay.getState().toast?.text).toBe('Names split');
  expect(refreshed(spy)).toEqual(['["changed"]', '["listDetail"]', '["listPrices"]', '["money"]', '["moneyProducts"]', '["moneyShops"]', '["productPrices"]', '["store","name:ALBERT HEIJN"]', '["stores"]']);
});
