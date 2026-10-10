import { act, fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AreaHeader } from '../AreaHeader';
import { TabScreen } from '../TabScreen';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
let mockUnread = 3;
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => mockUnread }));

beforeEach(() => { mockPush.mockClear(); mockUnread = 3; useSession.setState({ lang: 'en', demo: true }); });
const view = (node: React.ReactElement) => render(withQueryClient(withSafeArea(node)));

test('menu first, then profile, the title, the Inbox bell with its count, the Assistant', async () => {
  const r = await view(<AreaHeader title="Money" />);
  expect(r.getByTestId('header-menu')).toBeTruthy();
  expect(r.getByLabelText('Menu')).toBeTruthy();
  expect(r.getByLabelText('Settings')).toBeTruthy();
  expect(r.getByText('Money')).toBeTruthy();
  expect(r.getByLabelText(/^Inbox/)).toBeTruthy();
  expect(r.getByText('3')).toBeTruthy();
  expect(r.getByLabelText('Assistant')).toBeTruthy();
});

test('each button opens its place', async () => {
  const r = await view(<AreaHeader title="Plan" />);
  await act(async () => { fireEvent.press(r.getByLabelText('Settings')); });
  await act(async () => { fireEvent.press(r.getByLabelText(/^Inbox/)); });
  await act(async () => { fireEvent.press(r.getByLabelText('Assistant')); });
  expect(mockPush.mock.calls.map((c) => c[0])).toEqual(['/settings', '/inbox', '/assistant']);
});

test('the menu button opens the menu sheet', async () => {
  const r = await view(<AreaHeader title="Plan" />);
  await act(async () => { fireEvent.press(r.getByTestId('header-menu')); });
  expect(useOverlay.getState().sheet?.id).toBe('menu');
});

test('no unread: the bell is plain "Inbox" and shows no count', async () => {
  mockUnread = 0;
  const r = await view(<AreaHeader title="Agenda" />);
  expect(r.getByLabelText('Inbox')).toBeTruthy();
  expect(r.queryByText('0')).toBeNull();
});

test('a TabScreen draws the area header, a TabScreen with back draws the back header instead', async () => {
  const a = await view(<TabScreen title="Money"><Text>body</Text></TabScreen>);
  expect(a.getByLabelText('Assistant')).toBeTruthy();
  a.unmount();
  const b = await view(<TabScreen title="Transactions" back={{ label: 'Money', onPress: jest.fn() }}><Text>body</Text></TabScreen>);
  expect(b.getByText('Money')).toBeTruthy();
  expect(b.queryByLabelText('Assistant')).toBeNull();
  expect(b.queryByLabelText('Menu')).toBeNull();
});
