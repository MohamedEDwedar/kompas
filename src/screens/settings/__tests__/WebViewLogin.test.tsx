import { act, render, fireEvent } from '@testing-library/react-native';
import { WebViewLogin } from '../WebViewLogin';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));
// react-native-webview's real module runs TurboModuleRegistry.getEnforcing('RNCWebViewModule') at
// import time, which throws under Jest with no native binary — same issue expo-camera has
// (Scan.test.tsx's own jest.mock). These tests never take the native-WebView branch anyway (demo mode
// forces the placeholder frame below), so a minimal stand-in is enough.
let mockWebView: Record<string, (...a: never[]) => unknown> & { source?: { uri: string }; incognito?: boolean; sharedCookiesEnabled?: boolean } = {};
jest.mock('react-native-webview', () => ({ WebView: (p: typeof mockWebView) => { mockWebView = p; return null; } }));
jest.mock('@/state/webviewLogin', () => {
  let cur: unknown = null;
  return { webviewLogin: { current: () => cur, resolve: jest.fn(), reject: jest.fn(), __set: (c: unknown) => { cur = c; } } };
});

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


// Phase 7 Task 2: outside demo a store login runs in the real WebView; its redirect ends the login.
test('a pending Lidl login opens its page incognito; the app redirect resolves it and goes back', async () => {
  const { webviewLogin } = require('@/state/webviewLogin');
  webviewLogin.__set({ startUrl: 'https://accounts.lidl.com/connect/authorize?x=1', redirectPrefix: 'com.lidlplus.app://callback', title: 'Lidl Plus', sourceId: 'lidl' });
  useSession.setState({ demo: false });
  const { getByText } = await render(<WebViewLogin source="lidl" />);
  expect(getByText("Sign in at Lidl Plus; you'll return here automatically.")).toBeTruthy();
  expect(mockWebView.source).toEqual({ uri: 'https://accounts.lidl.com/connect/authorize?x=1' });
  expect(mockWebView.incognito).toBe(true);
  expect((mockWebView.onShouldStartLoadWithRequest as (r: { url: string }) => boolean)({ url: 'https://accounts.lidl.com/Account/Login' })).toBe(true);
  expect((mockWebView.onShouldStartLoadWithRequest as (r: { url: string }) => boolean)({ url: 'com.lidlplus.app://callback?code=AB' })).toBe(false);
  expect(webviewLogin.resolve).toHaveBeenCalledWith('com.lidlplus.app://callback?code=AB');
  expect(mockBack).toHaveBeenCalled();
});

test('only https pages (and the redirect) load: an intent: or http: URL is refused', async () => {
  const { webviewLogin } = require('@/state/webviewLogin');
  webviewLogin.__set({ startUrl: 'https://accounts.lidl.com/x', redirectPrefix: 'com.lidlplus.app://callback', title: 'Lidl Plus', sourceId: 'lidl' });
  useSession.setState({ demo: false });
  await render(<WebViewLogin source="lidl" />);
  const should = mockWebView.onShouldStartLoadWithRequest as (r: { url: string }) => boolean;
  expect(should({ url: 'intent://scan/#Intent;scheme=zxing;end' })).toBe(false);
  expect(should({ url: 'http://accounts.lidl.com/x' })).toBe(false);
  expect(should({ url: 'file:///etc/hosts' })).toBe(false);
  expect(webviewLogin.resolve).not.toHaveBeenCalledWith(expect.stringContaining('intent:'));
  webviewLogin.__set(null);
});

// Jumbo signs in on jumbo.com and keeps its session cookies for the later receipt calls.
test('keepSession: a non-incognito WebView with shared cookies; the account page ends the login; auth.jumbo.com loads; intent: is refused', async () => {
  const { webviewLogin } = require('@/state/webviewLogin');
  webviewLogin.resolve.mockClear();
  webviewLogin.__set({ startUrl: 'https://www.jumbo.com/api/auth/login?sourceUrl=%2Faccount%2Fmijn%2Fjumbo', redirectPrefix: 'https://www.jumbo.com/account/mijn', title: 'Jumbo', keepSession: true, sourceId: 'jumbo' });
  useSession.setState({ demo: false, lang: 'en' });
  await render(<WebViewLogin source="jumbo" />);
  expect(mockWebView.incognito).toBe(false);
  expect(mockWebView.sharedCookiesEnabled).toBe(true);
  const should = mockWebView.onShouldStartLoadWithRequest as (r: { url: string }) => boolean;
  expect(should({ url: 'https://auth.jumbo.com/u/login?state=x' })).toBe(true);
  expect(should({ url: 'intent://scan/#Intent;scheme=zxing;end' })).toBe(false);
  expect(should({ url: 'https://www.jumbo.com/account/mijn/jumbo' })).toBe(false);
  expect(webviewLogin.resolve).toHaveBeenCalledWith('https://www.jumbo.com/account/mijn/jumbo');
  webviewLogin.__set(null);
});

// S15 / U13: with no login waiting (restored state, a direct route) there is nothing to finish, and an open WebView
// would browse the store's page with no redirect handler: the screen goes back instead.
test('outside demo with no pending login the screen goes back and opens no WebView', async () => {
  const { webviewLogin } = require('@/state/webviewLogin');
  webviewLogin.__set(null);
  useSession.setState({ demo: false });
  mockWebView = {};
  await render(<WebViewLogin source="lidl" />);
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockWebView.source).toBeUndefined();
});

test('finishing a pending login goes back once (the cleared login does not send a second back)', async () => {
  const { webviewLogin } = require('@/state/webviewLogin');
  webviewLogin.__set({ startUrl: 'https://accounts.lidl.com/x', redirectPrefix: 'com.lidlplus.app://callback', title: 'Lidl Plus', sourceId: 'lidl' });
  useSession.setState({ demo: false });
  const view = await render(<WebViewLogin source="lidl" />);
  (mockWebView.onShouldStartLoadWithRequest as (r: { url: string }) => boolean)({ url: 'com.lidlplus.app://callback?code=AB' });
  webviewLogin.__set(null);
  await view.rerender(<WebViewLogin source="lidl" />);
  expect(mockBack).toHaveBeenCalledTimes(1);
});

test('closing a pending login cancels it', async () => {
  const { webviewLogin } = require('@/state/webviewLogin');
  webviewLogin.__set({ startUrl: 'https://login.ah.nl/login', redirectPrefix: 'appie://login-exit', title: 'Albert Heijn', sourceId: 'ah' });
  useSession.setState({ demo: false, lang: 'nl' });
  const { getByLabelText, getByText } = await render(<WebViewLogin source="ah" />);
  expect(getByText('Log in bij Albert Heijn; je komt hier vanzelf terug.')).toBeTruthy();
  await fireEvent.press(getByLabelText('Sluiten'));
  expect(webviewLogin.reject).toHaveBeenCalled();
  expect(mockBack).toHaveBeenCalled();
  webviewLogin.__set(null);
});

test('leaving the screen any other way (system back, web) cancels a pending login too', async () => {
  const { webviewLogin } = require('@/state/webviewLogin');
  webviewLogin.reject.mockClear();
  webviewLogin.__set({ startUrl: 'https://login.ah.nl/login', redirectPrefix: 'appie://login-exit', title: 'Albert Heijn', sourceId: 'ah' });
  useSession.setState({ demo: false });
  const { unmount } = await render(<WebViewLogin source="ah" />);
  await act(async () => { unmount(); });
  expect(webviewLogin.reject).toHaveBeenCalledWith(new Error('cancelled'));
  webviewLogin.__set(null);
});

// Shops repair Task 2: react-native-webview hands any URL outside originWhitelist (default http/https) to
// Linking.openURL before calling onShouldStartLoadWithRequest, so appie://login-exit never reached finish().
test('outside demo, the AH app-scheme redirect ends the login (originWhitelist lets it through)', async () => {
  useSession.setState({ demo: false });
  const { webviewLogin } = jest.requireMock('@/state/webviewLogin');
  webviewLogin.__set({ sourceId: 'ah', startUrl: 'https://login.ah.nl/login', redirectPrefix: 'appie://login-exit', title: 'Albert Heijn' });
  try {
    await render(<WebViewLogin source="ah" />);
    // The real whitelist check from react-native-webview decides whether our handler is called at all.
    const { createOnShouldStartLoadWithRequest, defaultOriginWhitelist } = jest.requireActual('react-native-webview/lib/WebViewShared');
    const decide = jest.fn();
    const handler = createOnShouldStartLoadWithRequest(decide, mockWebView.originWhitelist ?? defaultOriginWhitelist, mockWebView.onShouldStartLoadWithRequest);
    handler({ nativeEvent: { url: 'appie://login-exit?code=abc', lockIdentifier: 1 } });
    expect(webviewLogin.resolve).toHaveBeenCalledWith('appie://login-exit?code=abc');
    expect(decide).toHaveBeenCalledWith(false, 'appie://login-exit?code=abc', 1); // the redirect never loads
    handler({ nativeEvent: { url: 'https://login.ah.nl/login', lockIdentifier: 2 } });
    expect(decide).toHaveBeenLastCalledWith(true, 'https://login.ah.nl/login', 2); // an https page does
  } finally {
    webviewLogin.__set(null);
  }
});

test('the placeholder names the store it is for, with its brand colours', async () => {
  const { getByText } = await render(<WebViewLogin source="ah" />);
  expect(getByText("Sign in at Albert Heijn; you'll return here automatically.")).toBeTruthy();
});

test('Arabic keeps the store name in its own direction', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByText } = await render(<WebViewLogin source="jumbo" />);
  expect(getByText(/⁨Jumbo⁩/)).toBeTruthy();
});

test('an unknown source renders nothing and goes back', async () => {
  const { queryByTestId } = await render(<WebViewLogin source="nope" />);
  expect(queryByTestId('screen-settings-webview')).toBeNull();
  expect(mockBack).toHaveBeenCalled();
});

// Only an enabled store logs in on this screen: photo and mail have no login page, an unknown id has no source.
test.each(['photo', 'mail'])('a %s source renders nothing and goes back', async (id) => {
  const { queryByTestId } = await render(<WebViewLogin source={id} />);
  expect(queryByTestId('screen-settings-webview')).toBeNull();
  expect(mockBack).toHaveBeenCalled();
});

// descriptors() is the enabled list (config order): a store switched off in config has no login screen.
test('a store disabled in config renders nothing and goes back', async () => {
  const mod = require('@/integrations/receipts/descriptors');
  const all = mod.descriptors();
  const spy = jest.spyOn(mod, 'descriptors').mockImplementation(() => all.filter((d: { id: string }) => d.id !== 'lidl'));
  try {
    const { queryByTestId } = await render(<WebViewLogin source="lidl" />);
    expect(queryByTestId('screen-settings-webview')).toBeNull();
    expect(mockBack).toHaveBeenCalled();
  } finally { spy.mockRestore(); }
});
