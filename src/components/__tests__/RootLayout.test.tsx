import { render, fireEvent } from '@testing-library/react-native';
import { useSession } from '@/state/session';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ Stack: () => null, useGlobalSearchParams: () => mockParams }));
jest.mock('@/lib/cryptoPolyfill', () => ({}));
jest.mock('@/services/background/task', () => ({}));
jest.mock('@/components/AppProviders', () => ({ AppProviders: ({ children }: { children: unknown }) => children }));
jest.mock('@/components/OverlayHost', () => ({ OverlayHost: () => null }));
jest.mock('@/components/OverlayRouteGuard', () => ({ OverlayRouteGuard: () => null }));
jest.mock('@/components/DbGate', () => ({ DbGate: ({ children }: { children: unknown }) => children }));
jest.mock('@/components/NotificationTaps', () => ({ NotificationTaps: () => null }));
jest.mock('@/components/ShareTarget', () => ({ ShareTarget: () => null }));
jest.mock('@/components/ReceiptSourceHosts', () => ({ ReceiptSourceHosts: () => null }));
jest.mock('@/sharing/carriers/Hosts', () => ({ CarrierHosts: () => null }));

jest.mock('@/platform/runtime', () => ({ runtime: { os: 'android', isWeb: false } }));
import { runtime } from '@/platform/runtime';
import RootLayout, { ErrorBoundary } from '../../../app/_layout';
afterEach(() => { runtime.isWeb = false; });
beforeEach(() => useSession.setState({ demo: false, lang: 'en', state: null, demoKnown: true }));

// S11: on a phone any app can send a kompas:// link; one with ?demo=1 must not swap the owner's data for the demo.
test('a native deep link with ?demo=1&lang=nl&state=setup changes nothing in the session', async () => {
  runtime.isWeb = false;
  mockParams = { demo: '1', lang: 'nl', state: 'setup', theme: 'dark' };
  await render(<RootLayout />);
  expect(useSession.getState()).toMatchObject({ demo: false, lang: 'en', state: null });
});

test('the web build still reads the visual gate params', async () => {
  runtime.isWeb = true;
  mockParams = { demo: '1', lang: 'nl' };
  await render(<RootLayout />);
  expect(useSession.getState()).toMatchObject({ demo: true, lang: 'nl' });
});

// U15: a render crash ends in the themed view, with a working Try again.
test('ErrorBoundary shows the error view and retries', async () => {
  const retry = jest.fn(async () => undefined);
  const { getByText } = await render(<ErrorBoundary error={new Error('boom')} retry={retry} />);
  expect(getByText('Something went wrong')).toBeTruthy();
  await fireEvent.press(getByText('Try again'));
  expect(retry).toHaveBeenCalledTimes(1);
});
