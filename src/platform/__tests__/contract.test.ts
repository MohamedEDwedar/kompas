import { __setPlatformForTests, clipboard as clipboardOf } from '../registry';

beforeEach(() => jest.resetModules());
afterEach(() => { jest.dontMock('expo-linking'); jest.dontMock('expo-document-picker'); __setPlatformForTests(); });

// Each native adapter, with its Expo module mocked, honours the facility's contract (the same one a fake follows).
test('urlOpener: open resolves, canOpen is boolean, a rejecting scheme is a rejected promise (as Linking.openURL)', async () => {
  jest.doMock('expo-linking', () => ({ openURL: async (u: string) => { if (u.startsWith('nope:')) throw new Error('no handler'); }, canOpenURL: async (u: string) => !u.startsWith('nope:') }));
  const { urlOpener } = require('../providers/urlOpener');
  await expect(urlOpener.open('https://x')).resolves.toBeUndefined();
  await expect(urlOpener.open('nope://x')).rejects.toThrow();
  expect(await urlOpener.canOpen('nope://x')).toBe(false);
});

test('filePicker returns null on cancel and {uri,name} on pick', async () => {
  jest.doMock('expo-document-picker', () => ({ getDocumentAsync: jest.fn().mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///c/a.zip', name: 'a.zip' }] }) }));
  const { filePicker } = require('../providers/filePicker');
  expect(await filePicker.pick({})).toBeNull();
  expect(await filePicker.pick({})).toEqual({ uri: 'file:///c/a.zip', name: 'a.zip' });
});

test('filePicker passes the options the call sites use today', async () => {
  const getDocumentAsync = jest.fn().mockResolvedValue({ canceled: false, assets: [{ uri: 'u', name: 'n' }] });
  jest.doMock('expo-document-picker', () => ({ getDocumentAsync }));
  const { filePicker } = require('../providers/filePicker');
  await filePicker.pick({});
  expect(getDocumentAsync).toHaveBeenLastCalledWith({ type: '*/*', copyToCacheDirectory: true });
  expect(await filePicker.pickMany({})).toEqual([{ uri: 'u', name: 'n' }]);
  expect(getDocumentAsync).toHaveBeenLastCalledWith({ multiple: true, type: '*/*', copyToCacheDirectory: true });
});

test('the registry hands out the override and then the real adapter again', async () => {
  const fake = { setText: async () => {}, getText: async () => 'x' };
  __setPlatformForTests({ clipboard: fake });
  expect(clipboardOf()).toBe(fake);
  __setPlatformForTests();
  jest.doMock('expo-clipboard', () => ({ setStringAsync: async () => {}, getStringAsync: async () => 'y' }));
  expect(await clipboardOf().getText()).toBe('y');
});
