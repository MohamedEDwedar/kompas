import { act, fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { color } from '@theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { DEMO_STORES } from '@/data/demo/stores';
import { Lists } from '../Lists';

// Shopping list Task 15, Clarity C3 Task 10 (prototype Screen/Shopping, Screen/Shopping-Empty): the open lists by rhythm with progress and planned
// amounts, the finished ones below, and New list.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }), usePathname: () => '/shopping' }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-20T10:00:00Z')) };
});

beforeEach(() => {
  mockPush.mockClear();
  useOverlay.setState({ sheet: null });
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' }));

async function renderLists() {
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(<Lists />), client));
  await settleQueries(client);
  return r;
}
const text = (children: unknown) => ([] as unknown[]).concat(children).join('');
const names = (r: Awaited<ReturnType<typeof renderLists>>) => r.getAllByTestId('list-name').map((n) => text(n.props.children));

test('an auto-named list shows its name in the app language, a typed one as written', async () => {
  useSession.setState({ lang: 'nl' });
  const r = await renderLists();
  expect(names(r)).toEqual(['Bakker en markt', 'Wekelijks 14–20 sep', 'Maandelijks sep']);
});

test('the demo shows the open lists in rhythm order with progress and planned amounts, the history below', async () => {
  const r = await renderLists();
  expect(r.getByTestId('screen-shopping')).toBeTruthy();
  expect(r.getByText('Shopping')).toBeTruthy();
  expect(r.getByText('3 open lists')).toBeTruthy();
  expect(names(r)).toEqual(['Bakker en markt', 'Weekly 14–20 Sep', 'Monthly Sep']);
  for (const s of ['Day', 'Week', 'Month', 'today', '14–20 Sep', 'Sep', '3 of 4', '0 of 12', '5 of 9', '€11.80', '€34.93']) expect(r.getByText(s)).toBeTruthy();
  expect(r.getAllByText('planned').length).toBe(2);
  // Clarity C11: the month's list has no plan; its last check found where it is cheapest
  for (const s of ['€72.40', 'cheapest found', 'Albert Heijn']) expect(r.getByText(s)).toBeTruthy();
  expect(r.getByText('Open')).toBeTruthy();
  expect(r.getByText('Finished')).toBeTruthy();
  expect(r.getByText('7–13 Sep · paid €43.10')).toBeTruthy();
  expect(r.getByText('31 Aug – 6 Sep · paid €39.85')).toBeTruthy();
  expect(r.getAllByText('Use again').length).toBe(2);
  expect(r.getByText('Weekly 14–20 Sep renews on Monday'.replace('Weekly 14–20 Sep', '⁨Weekly 14–20 Sep⁩'))).toBeTruthy();
});

test('a list opens its page', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('Monthly Sep')); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/lists/12');
});

test('Shopping is an area root: the area header, Add an item, the lists, Browse with Products and Shops', async () => {
  const r = await renderLists();
  expect(r.getByTestId('screen-shopping')).toBeTruthy();
  expect(r.getByLabelText('Assistant')).toBeTruthy();
  expect(r.getByText('Add an item')).toBeTruthy();
  expect(r.getByText('Browse')).toBeTruthy();
  expect(r.getByText('Products')).toBeTruthy();
  expect(r.getByText('Cheapest shop for each')).toBeTruthy();
  expect(r.getByText('Shops')).toBeTruthy();
  // The count is the demo stores' own, the rows the demo Shops screen lists (8).
  expect(DEMO_STORES.length).toBe(8);
  expect(r.getByText(`${DEMO_STORES.length} shops`)).toBeTruthy();
});

test('Products and Shops open under Shopping', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('Products')); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/products');
  await act(async () => { fireEvent.press(r.getByText('Shops')); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/shops');
});

test('Add an item opens the add-item sheet for the first open list', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('Add an item')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'add-item', props: { listId: expect.any(Number) } });
});

test('New list opens the sheet', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('New list')); });
  expect(useOverlay.getState().sheet?.id).toBe('new-list');
});

test('the empty state: one line and the same button', async () => {
  useSession.setState({ state: 'empty' });
  const r = await renderLists();
  expect(r.getByTestId('screen-shopping-empty')).toBeTruthy();
  expect(r.queryByText('Add an item')).toBeNull();
  expect(r.getByText('Browse')).toBeTruthy();
  expect(r.getByText('Shops')).toBeTruthy();
  expect(r.getByText('No lists yet. Make one for the day, the week or the month.')).toBeTruthy();
  expect(r.queryByText('Open')).toBeNull();
  expect(r.getAllByText('New list').length).toBe(1);
});

test('Dutch and Arabic: the frame words, RTL numbers isolated', async () => {
  useSession.setState({ lang: 'nl' });
  let r = await renderLists();
  for (const s of ['Winkelen', '3 open lijsten', 'Nieuwe lijst', 'Afgerond', '3 van 4', '14–20 sep']) expect(r.getByText(s)).toBeTruthy();
  expect(r.getAllByText('gepland').length).toBe(2);
  expect(r.getByText('goedkoopst gevonden')).toBeTruthy();
  await r.unmount();
  useSession.setState({ lang: 'ar' });
  r = await renderLists();
  expect(text(r.getByText(/١١/).props.children)).toContain('يورو');
  expect(r.getByText('٣ من ٤')).toBeTruthy();
});

test('dark theme: the screen takes the dark tokens', async () => {
  useSession.setState({ theme: 'dark' });
  const r = await renderLists();
  expect(StyleSheet.flatten(r.getByTestId('screen-shopping').props.style).backgroundColor).toBe(color.dark.paper);
});
