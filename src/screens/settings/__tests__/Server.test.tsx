import { render, fireEvent } from '@testing-library/react-native';
import { Server } from '../Server';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  useSession.setState({ lang: 'en' });
  useOverlay.setState({ toast: null });
  mockBack.mockClear();
  jest.useRealTimers();
});

function renderScreen() {
  useSession.setState({ lang: 'en', theme: 'light' });
  return render(<Server />);
}

test('shows the server URL and masked API key as static text', async () => {
  const { getByText } = await renderScreen();
  expect(getByText('https://kompas.tail4f2a.ts.net')).toBeTruthy();
  expect(getByText('kp_••••••••••••••••7c1e')).toBeTruthy();
});

test('Test connection shows the ok toast', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Test connection'));
  expect(useOverlay.getState().toast?.text).toBe('Connection ok, 42 ms');
});
