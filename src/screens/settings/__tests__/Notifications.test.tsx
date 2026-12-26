import { act, render, fireEvent, waitFor } from '@testing-library/react-native';
import { Notifications } from '../Notifications';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { settings } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { formatTime } from '@/lib/dates';
import { notificationCopy } from '@/services/alerts/copy';
import type { Db } from '@/data/db';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
// A real (migrated, non-demo) database: the screen reads and writes its own settings rows.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
// Outside demo a change asks for a reschedule; the platform adapter is not what this screen test is about.
const mockReschedule = jest.fn();
jest.mock('@/services/notifications/Scheduler', () => ({ requestReschedule: (...a: unknown[]) => mockReschedule(...a) }));

beforeEach(() => {
  jest.useFakeTimers();
  mockDb = makeTestDb().db;
  useSession.setState({ state: null, lang: 'en', demo: true });
  mockPush.mockClear();
});
const renderScreen = async () => {
  const r = await render(withQueryClient(<Notifications />));
  await waitFor(() => expect(r.getByTestId('screen-settings-notifications')).toBeTruthy());
  return r;
};
afterEach(() => {
  useOverlay.setState({ sheet: null, toast: null });
  jest.useRealTimers();
});

// The pixel gate is blind to same-shaped rows in the wrong order (controller ruling 3) — the six kind
// toggles and the nine preview cards each get an explicit order assertion here.
test('renders the six notification kind toggles in the prototype order', async () => {
  const { getAllByText } = await renderScreen();
  const wanted = ['Left to spend per day', 'Fixed costs', 'Income & savings', 'Wishes & weekly look-ahead', 'Fixed costs ending', 'Bank'];
  expect(getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0])).toEqual(wanted);
});

test('the example of a wish says what the notice itself says', async () => {
  const r = await renderScreen();
  const { title, body } = notificationCopy('wish_decide', { label: 'Sneakers', amountCents: 8000 }, 'en');
  expect([!!r.queryByText(title), !!r.queryByText(body)]).toEqual([true, true]);
});

test('renders the nine preview NotificationCards in the prototype order', async () => {
  const { getAllByText } = await renderScreen();
  const wanted = [
    '€23 today',
    'Time to decide on a wish',
    'Rent €1,150 on Thursday',
    'Rent is at risk',
    'Income expected today',
    'Weekly look-ahead ready',
    'Energy ends on 1 Mar',
    'Bank connection expires in 3 days',
    'Kompas has not updated for 3 days',
  ];
  const escaped = wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  expect(getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0])).toEqual(wanted);
});

test('toggling a kind persists the full kinds object under Phase 6a group keys', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Left to spend per day'));
  // The write settles inside act (an async waitFor callback left an act scope open into the next test's render).
  await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
  expect(await getSetting(mockDb, 'notifications.kinds')).toEqual({ daily: false, fixed: true, payday: true, wishes: true, contracts: false, bank: true });
});

test('quiet hours row opens the quiet sheet', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Quiet hours'));
  expect(useOverlay.getState().sheet?.id).toBe('quiet');
});

test('Mute 24 hours persists mutedUntil and toasts the prototype figure in demo mode', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Mute 24 hours'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Muted until tomorrow 14:02'));
  expect(await getSetting<string>(mockDb, 'notifications.mutedUntil')).toEqual(expect.any(String));
});

test.each([
  ['en', 'Mute 24 hours', 'Muted until tomorrow'],
  ['nl', 'Demp 24 uur', 'Gedempt tot morgen'],
  ['ar', 'كتم ٢٤ ساعة', 'مكتوم حتى الغد'],
] as const)('outside demo (%s) the toast composes the real mute end through mutedUntil', async (lang, button, prefix) => {
  jest.useRealTimers();
  useSession.setState({ demo: false, lang });
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText(button));
  await waitFor(async () => {
    const until = await getSetting<string>(mockDb, 'notifications.mutedUntil');
    expect(useOverlay.getState().toast?.text).toBe(`${prefix} ${formatTime(until!, lang)}`);
  });
});

// Closeout C: outside demo the toggles and quiet hours are read back from the database.
test('outside demo the stored kinds and quiet hours show; the preview cards stay the static examples', async () => {
  jest.useRealTimers();
  useSession.setState({ demo: false });
  await mockDb.insert(settings).values([
    { key: 'notifications.kinds', value: JSON.stringify({ daily: false, contracts: true }), updatedAt: 'x' },
    { key: 'notifications.quiet', value: JSON.stringify({ from: '23:00', to: '06:30' }), updatedAt: 'x' },
  ]);
  const { getByLabelText, getByText } = await renderScreen();
  await waitFor(() => expect(getByText('23:00 – 06:30')).toBeTruthy());
  expect(getByLabelText('Left to spend per day').props.accessibilityState.checked).toBe(false);
  expect(getByLabelText('Fixed costs ending').props.accessibilityState.checked).toBe(true);
  expect(getByLabelText('Bank').props.accessibilityState.checked).toBe(true);
  expect(getByText('Weekly look-ahead ready')).toBeTruthy();
});
