import { render, fireEvent } from '@testing-library/react-native';
import { WebViewLogin } from '../WebViewLogin';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
// react-native-webview's real module runs TurboModuleRegistry.getEnforcing('RNCWebViewModule') at
// import time, which throws under Jest with no native binary — same issue expo-camera has
// (Scan.test.tsx's own jest.mock). These tests never take the native-WebView branch anyway (demo mode
// forces the placeholder frame below), so a minimal stand-in is enough.
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));

beforeEach(() => {
  jest.useFakeTimers();
  mockBack.mockClear();
  useSession.setState({ lang: 'en', demo: true });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterEach(() => jest.useRealTimers());

// Demo mode always shows the placeholder frame (task-5-brief.md), even on native — jsdom (this test
// environment) reports Platform.OS as ios/android depending on the RN preset, so this also proves the
// `demo` half of `useRealWebView`'s condition, not just the web half.
test('shows the Jumbo placeholder frame: header copy, store name, inert fields', async () => {
  const { getByTestId, getByText } = await render(<WebViewLogin source="jumbo" />);
  expect(getByTestId('screen-settings-webview')).toBeTruthy();
  expect(getByText("Sign in at Jumbo; you'll return here automatically.")).toBeTruthy();
  expect(getByText('Jumbo')).toBeTruthy();
  expect(getByText('Email address')).toBeTruthy();
  expect(getByText('Password')).toBeTruthy();
});

test('"Sign in" goes back and toasts "Jumbo connected"', async () => {
  const { getByText } = await render(<WebViewLogin source="jumbo" />);
  await fireEvent.press(getByText('Sign in'));
  expect(mockBack).toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Jumbo connected');
});

test('the close (x) button goes back', async () => {
  const { getByLabelText } = await render(<WebViewLogin source="jumbo" />);
  await fireEvent.press(getByLabelText('Close'));
  expect(mockBack).toHaveBeenCalled();
});
