import { render, fireEvent } from '@testing-library/react-native';
import { Notifications } from '../Notifications';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { muteFor24h, setSetting } from '@/data/repos/settings';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
// getDb()/setSetting() are called directly from the screen (no wrapping hook, same as
// src/components/sheets/__tests__/sheets.test.tsx's QuietHours mock) — expo-sqlite has no native
// module under jest-expo's component-test environment.
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));
jest.mock('@/data/repos/settings', () => ({
  setSetting: jest.fn().mockResolvedValue(undefined),
  muteFor24h: jest.fn().mockResolvedValue('2026-09-24T07:30:00.000Z'), // 09:30 in Amsterdam
}));
const mockSetSetting = setSetting as unknown as jest.Mock;
const mockMute = muteFor24h as unknown as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockPush.mockClear();
  mockSetSetting.mockClear();
});
afterEach(() => {
  useOverlay.setState({ sheet: null, toast: null });
  jest.useRealTimers();
});

// The pixel gate is blind to same-shaped rows in the wrong order (controller ruling 3) — the six kind
// toggles and the nine preview cards each get an explicit order assertion here.
test('renders the six notification kind toggles in the prototype order', async () => {
  const { getAllByText } = await render(<Notifications />);
  const wanted = ['Daily allowance', 'Fixed costs', 'Salary & savings', 'Wishes & weekly review', 'Contracts', 'Bank'];
  expect(getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0])).toEqual(wanted);
});

test('renders the nine preview NotificationCards in the prototype order', async () => {
  const { getAllByText } = await render(<Notifications />);
  const wanted = [
    '€ 23 today',
    'Sneakers € 80 — beslis nu',
    'Rent € 1.150 on Thursday',
    'Rent is at risk',
    'Salary expected today',
    'Weekly review ready',
    'Energy contract ends on 1 Mar',
    'Bank connection expires in 3 days',
    'Kompas has not updated for 3 days',
  ];
  const escaped = wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  expect(getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0])).toEqual(wanted);
});

test('toggling a kind flips the switch and persists the full kinds object', async () => {
  const { getByText } = await render(<Notifications />);
  await fireEvent.press(getByText('Daily allowance'));
  expect(mockSetSetting).toHaveBeenCalledWith({}, 'notifications.kinds', expect.objectContaining({ dailyBudget: false, bank: true }));
});

test('quiet hours row opens the quiet sheet', async () => {
  const { getByText } = await render(<Notifications />);
  await fireEvent.press(getByText('Quiet hours'));
  expect(useOverlay.getState().sheet?.id).toBe('quiet');
});

test('Mute 24 hours persists mutedUntil and toasts the prototype figure in demo mode', async () => {
  useSession.setState({ demo: true });
  const { getByText } = await render(<Notifications />);
  await fireEvent.press(getByText('Mute 24 hours'));
  expect(mockMute).toHaveBeenCalledWith({}, expect.any(Date));
  expect(useOverlay.getState().toast?.text).toBe('Muted until tomorrow 14:02');
});

test.each([
  ['en', 'Mute 24 hours', 'Muted until tomorrow 09:30'],
  ['nl', 'Demp 24 uur', 'Gedempt tot morgen 09:30'],
  ['ar', 'كتم 24 ساعة', 'مكتوم حتى الغد 09:30'],
] as const)('outside demo (%s) the toast composes the real mute end through mutedUntil', async (lang, button, toast) => {
  useSession.setState({ demo: false, lang });
  const { getByText } = await render(<Notifications />);
  await fireEvent.press(getByText(button));
  expect(useOverlay.getState().toast?.text).toBe(toast);
});
