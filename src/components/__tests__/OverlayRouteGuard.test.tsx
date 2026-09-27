import { act, render } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import { OverlayRouteGuard } from '../OverlayRouteGuard';
import { useOverlay } from '@/state/overlay';

// Owner report (27 Sep): going back left a sheet or dialog open over the previous screen. A sheet belongs to
// the screen it was opened on; leaving that screen (header back, system back, web back) closes it.
let mockPath = '/plan/outstanding';
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));
let backHandler: (() => boolean) | null = null;
beforeEach(() => {
  mockPath = '/plan/outstanding';
  useOverlay.setState({ sheet: null, dialog: null });
  backHandler = null;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => { backHandler = h as () => boolean; return { remove: () => { backHandler = null; } }; });
});
afterEach(() => jest.restoreAllMocks());

test('a sheet open when the screen changes closes; so does a dialog', async () => {
  const r = await render(<OverlayRouteGuard />);
  await act(async () => { useOverlay.getState().openSheet('purchase'); useOverlay.getState().openDialog('mail'); });
  mockPath = '/plan';
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().dialog).toBeNull();
});

test('a sheet opened together with the navigation stays open', async () => {
  const r = await render(<OverlayRouteGuard />);
  mockPath = '/plan/wishlist';
  await act(async () => { useOverlay.getState().openSheet('wish'); r.rerender(<OverlayRouteGuard />); });
  expect(useOverlay.getState().sheet?.id).toBe('wish');
});

test('the system back closes the dialog, then the sheet, before it leaves the screen', async () => {
  await render(<OverlayRouteGuard />);
  await act(async () => { useOverlay.getState().openSheet('purchase'); useOverlay.getState().openDialog('mail'); });
  let handled = false;
  await act(async () => { handled = backHandler!(); });
  expect(handled).toBe(true);
  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().sheet?.id).toBe('purchase');
  await act(async () => { handled = backHandler!(); });
  expect(handled).toBe(true);
  expect(useOverlay.getState().sheet).toBeNull();
  await act(async () => { handled = backHandler!(); });
  expect(handled).toBe(false); // nothing open: the screen goes back as usual
});

test('a sheet opened from another sheet goes back to that one on the system back', async () => {
  const onDismiss = jest.fn();
  await render(<OverlayRouteGuard />);
  await act(async () => { useOverlay.getState().openSheet('category', { onDismiss }); });
  await act(async () => { backHandler!(); });
  expect(onDismiss).toHaveBeenCalled();
});
