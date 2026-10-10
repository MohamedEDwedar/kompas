import { act, fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { color } from '@theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { FEATURES, GROUP_LABEL } from '@/navigation/features';
import { Lists } from '../Lists';

// Shopping list Task 15 (prototype Screen/Lists, Screen/Lists-Empty): the open lists by rhythm with progress and planned
// amounts, the finished ones below, and New list.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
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
  expect(r.getByTestId('screen-lists')).toBeTruthy();
  expect(r.getByText('Shopping list')).toBeTruthy();
  expect(r.getByText('3 open lists')).toBeTruthy();
  expect(names(r)).toEqual(['Bakker en markt', 'Weekly 14–20 Sep', 'Monthly Sep']);
  for (const s of ['Day', 'Week', 'Month', 'today', '14–20 Sep', 'Sep', '3 of 4', '0 of 12', '5 of 9', '€11.80', '€34.93']) expect(r.getByText(s)).toBeTruthy();
  expect(r.getAllByText('planned').length).toBe(3);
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

test('New list opens the sheet', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('New list')); });
  expect(useOverlay.getState().sheet?.id).toBe('new-list');
});

test('the empty state: one line and the same button', async () => {
  useSession.setState({ state: 'empty' });
  const r = await renderLists();
  expect(r.getByTestId('screen-lists-empty')).toBeTruthy();
  expect(r.getByText('No lists yet. Make one for the day, the week or the month.')).toBeTruthy();
  expect(r.queryByText('Open')).toBeNull();
  expect(r.getAllByText('New list').length).toBe(1);
});

test('Dutch and Arabic: the frame words, RTL numbers isolated', async () => {
  useSession.setState({ lang: 'nl' });
  let r = await renderLists();
  for (const s of ['Boodschappenlijst', '3 open lijsten', 'Nieuwe lijst', 'Afgerond', '3 van 4', '14–20 sep']) expect(r.getByText(s)).toBeTruthy();
  expect(r.getAllByText('gepland').length).toBe(3);
  await r.unmount();
  useSession.setState({ lang: 'ar' });
  r = await renderLists();
  expect(text(r.getByText(/١١/).props.children)).toContain('يورو');
  expect(r.getByText('٣ من ٤')).toBeTruthy();
});

test('dark theme: the screen takes the dark tokens', async () => {
  useSession.setState({ theme: 'dark' });
  const r = await renderLists();
  expect(StyleSheet.flatten(r.getByTestId('screen-lists').props.style).backgroundColor).toBe(color.dark.paper);
});

test('the drawer lists Shopping list under Shopping, no longer planned', () => {
  const f = FEATURES.find((x) => x.key === 'lists');
  expect(f).toMatchObject({ route: '/shopping', group: 'shopping', icon: 'list', labelId: 'shopping-list' });
  expect(f?.planned).toBeUndefined();
  expect(GROUP_LABEL.shopping).toBeTruthy();
});
