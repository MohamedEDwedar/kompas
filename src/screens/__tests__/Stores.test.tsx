import { act, fireEvent, render, within } from '@testing-library/react-native';
import { PixelRatio, StyleSheet } from 'react-native';
import { STORE_ROW_HEIGHT, storeRowHeight } from '@/components/StoreRow';
import { color, category } from '@theme';
import type { Db } from '@/data/db';
import { useSession } from '@/state/session';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { storeDb } from '@/test-utils/storeFixture';
import { FEATURES } from '@/navigation/features';
import { tint } from '@/lib/theme';
import { Stores } from '../Stores';

// Winkels Task 7 (stores spec §3.1): the list of shops, its sort chips, its search and its empty states.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
// Real data runs on the fixture's day (20 Sep 2026, period 24 Aug – 23 Sep); the demo keeps its own (13 Sep).
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-20T10:00:00Z')) };
});

beforeEach(() => {
  mockPush.mockClear();
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' }));

async function renderStores() {
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(<Stores />), client));
  await settleQueries(client);
  return r;
}
type R = Awaited<ReturnType<typeof renderStores>>;
const text = (children: unknown) => ([] as unknown[]).concat(children).join('');
const names = (r: R) => r.getAllByTestId('store-name').map((n) => text(n.props.children));
const DEMO_SPEND = ['Albert Heijn', 'Lidl', 'Thuisbezorgd', 'Jumbo', 'bol.com', 'Netflix', 'Kruidvat', 'Bakkerij Van Dijk'];

test('the demo lists its eight stores by the all-time total, with the meta, the amount and the sources', async () => {
  const r = await renderStores();
  expect(r.getByTestId('screen-stores')).toBeTruthy();
  expect(names(r)).toEqual(DEMO_SPEND);
  expect(r.getByText('48 transactions · last 12 Sep')).toBeTruthy();
  expect(r.getByText('€1,809.20')).toBeTruthy();
  expect(r.getByPlaceholderText('Search a shop')).toBeTruthy();
  const ah = r.getAllByTestId('store-row')[0];
  expect(within(ah).queryAllByTestId('icon-bank').length).toBe(1);
  expect(within(ah).queryAllByTestId('icon-receipt').length).toBe(1);
  expect(within(ah).queryAllByTestId('icon-camera').length).toBe(1);
  expect(within(ah).queryAllByTestId('icon-inbox').length).toBe(0);
  expect(within(ah).getByLabelText('Photo')).toBeTruthy();
});

test('Recent and A–Z reorder the list', async () => {
  const r = await renderStores();
  await act(async () => { fireEvent.press(r.getByText('Recent')); });
  expect(names(r)).toEqual(['Albert Heijn', 'Lidl', 'bol.com', 'Thuisbezorgd', 'Jumbo', 'Netflix', 'Bakkerij Van Dijk', 'Kruidvat']);
  await act(async () => { fireEvent.press(r.getByText('A–Z')); });
  expect(names(r)).toEqual(['Albert Heijn', 'Bakkerij Van Dijk', 'bol.com', 'Jumbo', 'Kruidvat', 'Lidl', 'Netflix', 'Thuisbezorgd']);
});

test('the search looks through the names and every spelling; no hit shows one line and a button', async () => {
  const r = await renderStores();
  await act(async () => { fireEvent.changeText(r.getByPlaceholderText('Search a shop'), 'ah'); });
  expect(names(r)).toEqual(['Albert Heijn']);
  await act(async () => { fireEvent.changeText(r.getByPlaceholderText('Search a shop'), 'zzz'); });
  expect(r.queryAllByTestId('store-name')).toEqual([]);
  expect(r.getByText('No shop found.')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Clear search')); });
  expect(names(r)).toEqual(DEMO_SPEND);
});

test('no purchases: one line and the import button (demo state and a real empty database)', async () => {
  useSession.setState({ state: 'empty' });
  let r = await renderStores();
  expect(r.getByTestId('screen-stores-empty')).toBeTruthy();
  expect(r.getByText('No transactions yet.')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Add a source')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
  await r.unmount();
  mockDb = (await storeDb()).db;
  useSession.setState({ demo: false, state: null });
  r = await renderStores();
  expect(r.getByText('No transactions yet.')).toBeTruthy();
  expect(r.queryByPlaceholderText('Search a shop')).toBeNull();
});

test('a row opens the store', async () => {
  const r = await renderStores();
  await act(async () => { fireEvent.press(r.getByText('bol.com')); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/shops/bol.com');
  await act(async () => { fireEvent.press(r.getByText('Albert Heijn')); });
  expect(mockPush).toHaveBeenLastCalledWith('/shopping/shops/albert%20heijn');
});

test('real data: the stores from the database, in Dutch', async () => {
  const s = await storeDb();
  mockDb = s.db;
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await s.bank('name:ALBERT HEIJN', '2026-08-02', -3000);
  await s.bank('atm', '2026-09-10', -5000);
  useSession.setState({ demo: false, lang: 'nl' });
  const r = await renderStores();
  expect(names(r)).toEqual(['Albert Heijn']);
  expect(r.getByText('2 transacties · laatst 12 sep')).toBeTruthy();
  expect(r.getByText('€ 97,42')).toBeTruthy();
  expect(r.getByText('€ 67,42 deze periode')).toBeTruthy();
  expect(r.getByText('Winkels')).toBeTruthy();
});

test('Arabic: a Latin store name is isolated (never mirrored) and the amounts are isolated', async () => {
  useSession.setState({ lang: 'ar' });
  const r = await renderStores();
  expect(names(r)[0]).toBe('⁨Albert Heijn⁩');
  const amount = text(r.getAllByTestId('store-amount')[0].props.children);
  expect(amount.startsWith('؜')).toBe(true); // the Arabic letter mark: the amount's run is its own
  expect(amount).toContain('يورو');
  expect(r.getByText('؜٤٨ معاملة · آخرها ١٢ سبتمبر'.replace('؜', ''))).toBeTruthy();
});

test('dark theme: the screen and the badges take the dark tokens', async () => {
  useSession.setState({ theme: 'dark' });
  const r = await renderStores();
  expect(StyleSheet.flatten(r.getByTestId('screen-stores').props.style).backgroundColor).toBe(color.dark.paper);
  const badge = StyleSheet.flatten(r.getAllByTestId('store-badge')[0].props.style);
  expect(badge.width).toBe(36);
  expect(badge.backgroundColor).toBe(tint(category.dark.boodschappen, 0.14));
});

test('the drawer lists Shops in Shopping, now that the screen exists', () => {
  const f = FEATURES.find((x) => x.key === 'shops');
  expect(f).toMatchObject({ route: '/shopping/shops', group: 'shopping', icon: 'store', labelId: 'shops' });
});

test('the meta sentence: the English plural and the Dutch and Arabic rules for any count and day', () => {
  const { storeMeta } = jest.requireActual('@/i18n/compose') as typeof import('@/i18n/compose');
  expect(storeMeta(1, '3 Mar', 'en')).toBe('1 transaction · last 3 Mar');
  expect(storeMeta(1, '3 Mar', 'nl')).toBe('1 transactie · laatst 3 mrt');
  expect(storeMeta(2, '3 Mar', 'ar')).toBe('معاملتان · آخرهما ٣ مارس');
  expect(storeMeta(7, '24 Dec', 'ar')).toBe('٧ معاملات · آخرها ٢٤ ديسمبر');
  expect(storeMeta(300, '24 Dec', 'nl')).toBe('300 transacties · laatst 24 dec');
  expect(storeMeta(300, '24 Dec', 'ar')).toBe('٣٠٠ معاملةً · آخرها ٢٤ ديسمبر');
  const { thisPeriod } = jest.requireActual('@/i18n/compose') as typeof import('@/i18n/compose');
  const amount = '⁦؜٥٫٠٠ يورو⁩';
  expect(thisPeriod(amount, 'ar')).toBe(`${amount} هذه الفترة`);
});

// A1/A2 (deferred review): the row follows the system font scale; the amount never shrinks.
test('the row height follows the system font scale and the amount does not shrink', async () => {
  expect(storeRowHeight(1)).toBe(STORE_ROW_HEIGHT);
  expect(storeRowHeight(1.5)).toBeGreaterThan(STORE_ROW_HEIGHT);
  const spy = jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1.5);
  try {
    const r = await renderStores();
    let n = r.getAllByTestId('store-badge')[0].parent; while (n && StyleSheet.flatten(n.props.style)?.height === undefined) n = n.parent;
    expect(StyleSheet.flatten(n?.props.style).height).toBe(storeRowHeight());
    expect(StyleSheet.flatten(r.getAllByTestId('store-amount')[0].props.style).flexShrink).toBe(0);
  } finally { spy.mockRestore(); }
});

test('Shops reads back to Shopping, and the empty action opens Sources', async () => {
  const r = await renderStores();
  expect(within(r.getByTestId('header-back')).getByText('Shopping')).toBeTruthy();
  useSession.setState({ state: 'empty' });
  const e = await renderStores();
  await act(async () => { fireEvent.press(e.getByText('Add a source')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
});
