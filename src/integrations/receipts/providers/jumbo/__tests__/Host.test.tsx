import { StyleSheet } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { JumboHost as JumboBridge } from '../Host';
import { BridgeUnavailable, bridgeDemand, jumboBridge } from '../bridge';

// The real react-native-webview needs a native binary (see WebViewLogin.test.tsx); this stand-in records
// the props and the scripts injected through the ref.
let mockProps: Record<string, (...a: never[]) => unknown> & { source?: { uri: string }; containerStyle?: object; incognito?: boolean; sharedCookiesEnabled?: boolean } = {};
const mockInject = jest.fn();
jest.mock('react-native-webview', () => {
  const React = require('react');
  return {
    WebView: React.forwardRef((p: typeof mockProps, ref: React.Ref<unknown>) => {
      mockProps = p;
      React.useImperativeHandle(ref, () => ({ injectJavaScript: mockInject }));
      return null;
    }),
  };
});

const reply = (id: number, status: number, body: string) =>
  act(async () => { mockProps.onMessage({ nativeEvent: { url: 'https://www.jumbo.com/', data: JSON.stringify({ id, status, body }) } } as never); });
const idOf = (call: number) => Number(/const id = (\d+)/.exec(mockInject.mock.calls[call][0])![1]);
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const ready = async () => { const r = await render(<JumboBridge />); await act(async () => { mockProps.onLoadEnd(); }); return r; };

beforeEach(() => { jest.useFakeTimers(); mockInject.mockClear(); });

// First test of the file: bridgeDemand is module state and, once wanted, stays wanted for the session.
test('S3: nothing is mounted (no request to Jumbo) until the marker, a login or a bridge call wants it', async () => {
  mockProps = {};
  const r = await render(<JumboBridge />);
  await flush();
  expect(mockProps.source).toBeUndefined();
  await act(async () => { await expect(jumboBridge.get('/a', {})).rejects.toBeInstanceOf(BridgeUnavailable); }); // the call is the demand
  expect(bridgeDemand.isWanted()).toBe(true);
  expect(mockProps.source).toEqual({ uri: 'https://www.jumbo.com/' });
  await r.unmount();
});
afterEach(() => jest.useRealTimers());

test('loads jumbo.com in a persistent, cookie-sharing WebView', async () => {
  const r = await render(<JumboBridge />);
  expect(mockProps.source).toEqual({ uri: 'https://www.jumbo.com/' });
  expect(mockProps.incognito).toBe(false);
  expect(mockProps.sharedCookiesEnabled).toBe(true);
  await r.unmount();
});

// react-native-webview wraps the WebView in a `flex: 1` container that `style` does not reach; without these the
// bridge takes half of the root layout.
test('only www.jumbo.com may load in the bridge, and only its pages may answer it', async () => {
  const r = await ready();
  expect(mockProps.originWhitelist).toEqual(['https://www.jumbo.com']);
  const p = jumboBridge.get('/a', {});
  await flush();
  const msg = (url: string | undefined) => act(async () => { mockProps.onMessage({ nativeEvent: { url, data: JSON.stringify({ id: idOf(0), status: 200, body: 'evil' }) } } as never); });
  let done = false; p.then(() => { done = true; });
  for (const u of ['https://evil.example/', 'https://www.jumbo.com.evil.example/', 'http://www.jumbo.com/', undefined]) await msg(u);
  await flush();
  expect(done).toBe(false);
  await msg('https://www.jumbo.com/account');
  await expect(p).resolves.toEqual({ status: 200, body: 'evil' });
  await r.unmount();
});

test('stays a 1x1 absolute, invisible box that cannot take layout space', async () => {
  const { getByTestId, unmount } = await render(<JumboBridge />);
  expect(StyleSheet.flatten(getByTestId('jumbo-bridge').props.style)).toMatchObject({ position: 'absolute', width: 1, height: 1, opacity: 0 });
  expect(mockProps.containerStyle).toMatchObject({ flex: 0, width: 1, height: 1 });
  await unmount();
});

test('get before the page has loaded rejects BridgeUnavailable', async () => {
  const r = await render(<JumboBridge />);
  await expect(jumboBridge.get('/api/x', {})).rejects.toBeInstanceOf(BridgeUnavailable);
  await r.unmount();
});

test('get injects a fetch of the path and resolves with the reply by id', async () => {
  const r = await ready();
  const p = jumboBridge.get('/api/receipts?page=1', { 'x-a': 'b' });
  await flush();
  const js = mockInject.mock.calls[0][0] as string;
  expect(js).toContain('/api/receipts?page=1');
  expect(js).toContain('"x-a":"b"');
  expect(js).toContain("credentials:'include'");
  expect(js).not.toContain('document.cookie');
  await reply(idOf(0), 200, 'hello');
  await expect(p).resolves.toEqual({ status: 200, body: 'hello' });
  await r.unmount();
});

test('ignores messages that are not JSON objects with a known id', async () => {
  const r = await ready();
  const p = jumboBridge.get('/a', {});
  await flush();
  await act(async () => { mockProps.onMessage({ nativeEvent: { url: 'https://www.jumbo.com/', data: 'nope' } } as never); });
  await act(async () => { mockProps.onMessage({ nativeEvent: { url: 'https://www.jumbo.com/', data: '[1]' } } as never); });
  await reply(9999, 200, 'x');
  let done = false; p.then(() => { done = true; });
  await flush();
  expect(done).toBe(false);
  await reply(idOf(0), 204, '');
  await expect(p).resolves.toEqual({ status: 204, body: '' });
  await r.unmount();
});

test('two gets run one after the other', async () => {
  const r = await ready();
  const a = jumboBridge.get('/a', {});
  const b = jumboBridge.get('/b', {});
  await flush();
  expect(mockInject).toHaveBeenCalledTimes(1);
  await reply(idOf(0), 200, 'A');
  await expect(a).resolves.toEqual({ status: 200, body: 'A' });
  await flush();
  expect(mockInject).toHaveBeenCalledTimes(2);
  expect(mockInject.mock.calls[1][0]).toContain('/b');
  await reply(idOf(1), 200, 'B');
  await expect(b).resolves.toEqual({ status: 200, body: 'B' });
  await r.unmount();
});

test('no reply within 20 s rejects with a timeout, and the queue moves on', async () => {
  const r = await ready();
  const a = jumboBridge.get('/a', {});
  const b = jumboBridge.get('/b', {});
  a.catch(() => undefined);
  await flush();
  await act(async () => { jest.advanceTimersByTime(20000); });
  await expect(a).rejects.toThrow('jumbo bridge timeout');
  await flush();
  expect(mockInject).toHaveBeenCalledTimes(2);
  await reply(idOf(1), 200, 'B');
  await expect(b).resolves.toEqual({ status: 200, body: 'B' });
  await r.unmount();
});

const HOME_NAV = 'window.location.href = "https://www.jumbo.com/"';

test('the injected script checks the page is on www.jumbo.com before fetching', async () => {
  const r = await ready();
  const p = jumboBridge.get('/a', {});
  p.catch(() => undefined);
  await flush();
  expect(mockInject.mock.calls[0][0]).toContain("location.origin !== 'https://www.jumbo.com'");
  await reply(idOf(0), 200, '');
  await p;
  await r.unmount();
});

test('a -1 reply (page off jumbo.com) sends the page home and retries once', async () => {
  const r = await ready();
  const p = jumboBridge.get('/a', {});
  await flush();
  await reply(idOf(0), -1, '');
  await flush();
  expect(mockInject.mock.calls[1][0]).toContain(HOME_NAV);
  expect(mockInject).toHaveBeenCalledTimes(2);
  await act(async () => { mockProps.onLoadEnd(); });
  await flush();
  expect(mockInject).toHaveBeenCalledTimes(3);
  await reply(idOf(2), 200, 'ok');
  await expect(p).resolves.toEqual({ status: 200, body: 'ok' });
  await r.unmount();
});

test('-1 twice rejects BridgeUnavailable', async () => {
  const r = await ready();
  const p = jumboBridge.get('/a', {});
  p.catch(() => undefined);
  await flush();
  await reply(idOf(0), -1, '');
  await flush();
  await act(async () => { mockProps.onLoadEnd(); });
  await flush();
  await reply(idOf(2), -1, '');
  await expect(p).rejects.toBeInstanceOf(BridgeUnavailable);
  await r.unmount();
});

test('clearSession resolves only after the home page loads, not after the logout redirect', async () => {
  const r = await ready();
  let done = false;
  const p = jumboBridge.clearSession().then(() => { done = true; });
  await flush();
  expect(mockInject.mock.calls[0][0]).toContain('https://www.jumbo.com/api/auth/logout');
  await act(async () => { mockProps.onLoadEnd(); }); // the logout redirect's load
  await flush();
  expect(mockInject.mock.calls[1][0]).toContain(HOME_NAV);
  expect(done).toBe(false);
  await act(async () => { mockProps.onLoadEnd(); }); // the home page
  await p;
  expect(done).toBe(true);
  await r.unmount();
});

test('unmounting makes the bridge unavailable again', async () => {
  jest.useRealTimers(); // React flushes effect cleanups through setImmediate, which fake timers swallow
  const { unmount } = await render(<JumboBridge />);
  await act(async () => { mockProps.onLoadEnd(); });
  await unmount();
  await expect(jumboBridge.get('/a', {})).rejects.toBeInstanceOf(BridgeUnavailable);
});
