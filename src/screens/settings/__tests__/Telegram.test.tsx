import { render, fireEvent } from '@testing-library/react-native';
import { Telegram } from '../Telegram';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ state: null, lang: 'en' });
  mockPush.mockClear();
});
afterEach(() => {
  useOverlay.setState({ toast: null });
  jest.useRealTimers();
});

test('renders the bot status, masked token and both toggles on', async () => {
  const { getByText } = await render(<Telegram />);
  expect(getByText('@kompas_mo_bot')).toBeTruthy();
  expect(getByText('connected')).toBeTruthy();
  expect(getByText('7301••••••••••••:AAH••••••••••')).toBeTruthy();
  expect(getByText('Notifications via Telegram')).toBeTruthy();
  expect(getByText('Allow commands')).toBeTruthy();
});

test('Send test message toasts, demo mode content', async () => {
  useSession.setState({ demo: true });
  const { getByText } = await render(<Telegram />);
  await fireEvent.press(getByText('Send test message'));
  expect(useOverlay.getState().toast?.text).toBe('Test message sent');
});
