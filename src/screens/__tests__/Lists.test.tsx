import { act, fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { color } from '@theme';
import type { Db } from '@/data/db';
import { openLists } from '@/data/repos/shopping';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { storeDb } from '@/test-utils/storeFixture';
import { FEATURES, GROUP_LABEL } from '@/navigation/features';
import { Lists } from '../Lists';

// Shopping list Task 15 (prototype Screen/Lists, Screen/Lists-Empty): the open lists by rhythm with progress and planned
// amounts, the finished ones below, and New list.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-20T10:00:00Z')) };
});

beforeEach(() => {
  mockPush.mockClear();
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' }));

async function renderLists() {
  const r = await render(withQueryClient(withSafeArea(<Lists />)));
  await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
  return r;
}
const text = (children: unknown) => ([] as unknown[]).concat(children).join('');
const names = (r: Awaited<ReturnType<typeof renderLists>>) => r.getAllByTestId('list-name').map((n) => text(n.props.children));

test('the demo shows the open lists in rhythm order with progress and planned amounts, the history below', async () => {
  const r = await renderLists();
  expect(r.getByTestId('screen-lists')).toBeTruthy();
  expect(r.getByText('Shopping list')).toBeTruthy();
  expect(r.getByText('3 open lists')).toBeTruthy();
  expect(names(r)).toEqual(['Bakker en markt', 'Weekboodschappen', 'Maandvoorraad']);
  for (const s of ['Day', 'Week', 'Month', 'today', '14–20 Sep', 'Sep', '3 of 4', '0 of 12', '5 of 9', '€11.80', '€34.93']) expect(r.getByText(s)).toBeTruthy();
  expect(r.getAllByText('planned').length).toBe(3);
  expect(r.getByText('Open')).toBeTruthy();
  expect(r.getByText('Finished')).toBeTruthy();
  expect(r.getByText('7–13 Sep · paid €43.10')).toBeTruthy();
  expect(r.getByText('31 Aug – 6 Sep · paid €39.85')).toBeTruthy();
  expect(r.getAllByText('Use again').length).toBe(2);
  expect(r.getByText('Weekboodschappen renews on Monday'.replace('Weekboodschappen', '⁨Weekboodschappen⁩'))).toBeTruthy();
});

test('a list opens its page', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('Maandvoorraad')); });
  expect(mockPush).toHaveBeenCalledWith('/lists/12');
});

test('New list in the demo goes to the week list', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('New list')); });
  expect(mockPush).toHaveBeenCalledWith('/lists/1');
});

test('the empty state: one line and the same button', async () => {
  useSession.setState({ state: 'empty' });
  const r = await renderLists();
  expect(r.getByTestId('screen-lists-empty')).toBeTruthy();
  expect(r.getByText('No lists yet. Make one for the day, the week or the month.')).toBeTruthy();
  expect(r.queryByText('Open')).toBeNull();
  expect(r.getAllByText('New list').length).toBe(1);
});

test('real data: New list makes a week list for this week in the three biggest stores and opens it', async () => {
  const s = await storeDb();
  mockDb = s.db;
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await s.rule('name:LIDL', 'Lidl', 'boodschappen');
  await s.rule('name:JUMBO', 'Jumbo', 'boodschappen');
  await s.rule('name:KRUIDVAT', 'Kruidvat', 'verzorging');
  await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await s.bank('name:LIDL', '2026-09-10', -4000);
  await s.bank('name:JUMBO', '2026-09-09', -3000);
  await s.bank('name:KRUIDVAT', '2026-09-08', -500);
  useSession.setState({ demo: false });
  const r = await renderLists();
  expect(r.getByTestId('screen-lists-empty')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('New list')); });
  await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
  const [l] = await openLists(s.db);
  expect([l.rhythm, l.startsOn, l.endsOn, l.storeKeys]).toEqual(['week', '2026-09-14', '2026-09-20', ['name:ALBERT HEIJN', 'name:LIDL', 'name:JUMBO']]);
  expect(mockPush).toHaveBeenCalledWith(`/lists/${l.id}`);
  expect(r.getByText('1 open list')).toBeTruthy();
  expect(r.getByText('Weekboodschappen')).toBeTruthy();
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
  expect(f).toMatchObject({ route: '/lists', group: 'shopping', icon: 'list', labelId: 'shopping-list' });
  expect(f?.planned).toBeUndefined();
  expect(GROUP_LABEL.shopping).toBeTruthy();
});
