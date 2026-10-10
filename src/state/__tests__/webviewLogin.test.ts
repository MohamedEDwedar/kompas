import { webviewLogin } from '../webviewLogin';
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (p: string) => mockPush(p) } }));

// Phase 7 Task 2: a source's login() waits here for the WebView screen to see the redirect.
const opts = { startUrl: 'https://accounts.lidl.com/connect/authorize?x', redirectPrefix: 'com.lidlplus.app://callback', title: 'Lidl Plus', sourceId: 'lidl' };

test('start opens the login screen and resolves with the redirect the screen reports', async () => {
  const p = webviewLogin.start(opts);
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/shops/login/lidl');
  expect(webviewLogin.current()).toMatchObject({ sourceId: 'lidl', redirectPrefix: 'com.lidlplus.app://callback' });
  webviewLogin.resolve('com.lidlplus.app://callback?code=AB12');
  await expect(p).resolves.toBe('com.lidlplus.app://callback?code=AB12');
  expect(webviewLogin.current()).toBeNull();
});
test('closing the screen rejects; a second start replaces a stale one', async () => {
  const stale = webviewLogin.start(opts);
  const p = webviewLogin.start({ ...opts, sourceId: 'ah' });
  await expect(stale).rejects.toThrow('cancelled');
  webviewLogin.reject(new Error('cancelled'));
  await expect(p).rejects.toThrow('cancelled');
  expect(webviewLogin.current()).toBeNull();
});
