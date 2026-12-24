import { renderHook, act } from '@testing-library/react-native';
import { useReconnect } from '../useReconnect';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

let mockSettle: (fail?: Error) => void = () => {};
const mockRenew = jest.fn((_id: number, _b: unknown) => new Promise<void>((resolve, reject) => { mockSettle = (e) => (e ? reject(e) : resolve()); }));
const mockHasApp = jest.fn(async () => true);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/useBankConnect', () => ({ useBankActions: () => ({ renew: mockRenew, hasApplication: mockHasApp }) }));

const bank = { connectionId: 3, name: 'ABN AMRO', country: 'NL' };
beforeEach(() => { mockRenew.mockClear(); mockPush.mockClear(); useSession.setState({ demo: false, lang: 'en' }); useOverlay.setState({ toast: null }); });

// Today and Sources each hold the hook, and leaving a screen mounts a new one: one consent at a time for all of them.
test('a consent being started blocks a second one from another screen, or from the same screen opened again', async () => {
  const today = await renderHook(() => useReconnect());
  const sources = await renderHook(() => useReconnect());
  await act(async () => { today.result.current(bank); });
  await act(async () => { sources.result.current(bank); });
  await today.unmount();
  const again = await renderHook(() => useReconnect());
  await act(async () => { again.result.current(bank); });
  expect(mockRenew).toHaveBeenCalledTimes(1);
  await act(async () => { mockSettle(); });
});

test('after a start that failed, the toast says connecting failed and the button works again', async () => {
  const r = await renderHook(() => useReconnect());
  await act(async () => { r.result.current(bank); });
  await act(async () => { mockSettle(new Error('offline')); });
  expect(useOverlay.getState().toast?.text).toBe('Connecting failed. Try again.');
  await act(async () => { r.result.current(bank); });
  expect(mockRenew).toHaveBeenCalledTimes(2);
  await act(async () => { mockSettle(); });
});

// After a restore the connections are there, the application (its key stays in the old phone's keystore) is not.
test('without the bank application the tap opens its setup, with no "opens in the browser"; afterwards it reconnects', async () => {
  mockHasApp.mockResolvedValueOnce(false);
  const r = await renderHook(() => useReconnect());
  await act(async () => { r.result.current(bank); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/banks/add');
  expect(mockRenew).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast).toBeNull();
  await act(async () => { r.result.current(bank); });
  expect(mockRenew).toHaveBeenCalledTimes(1);
  await act(async () => { mockSettle(); });
});

test('a keystore that cannot be read is a failed start, not a missing application', async () => {
  mockHasApp.mockRejectedValueOnce(new Error('locked'));
  const r = await renderHook(() => useReconnect());
  await act(async () => { r.result.current(bank); });
  expect(mockPush).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Connecting failed. Try again.');
});
