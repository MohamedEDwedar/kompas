import { act, render } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import { OverlayRouteGuard } from '../OverlayRouteGuard';
import { useOverlay } from '@/state/overlay';
import { resetBackTrail } from '@/navigation/goBack';

// Owner report (27 Sep): going back left a sheet or dialog open over the previous screen. A sheet belongs to
// the screen it was opened on; leaving that screen (header back, system back, web back) closes it.
let mockPath = '/plan/outstanding';
let mockCanGoBack = true;
const mockReplace = jest.fn();
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => mockPath, router: { canGoBack: () => mockCanGoBack, replace: (h: string) => mockReplace(h), navigate: (h: string) => mockNavigate(h) } }));
let backHandler: (() => boolean) | null = null;
beforeEach(() => {
  mockPath = '/plan/outstanding';
  mockCanGoBack = true;
  mockReplace.mockClear();
  mockNavigate.mockClear();
  resetBackTrail();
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
  await act(async () => { useOverlay.getState().openSheet('explain'); r.rerender(<OverlayRouteGuard />); });
  expect(useOverlay.getState().sheet?.id).toBe('explain');
});

test('the system back closes the dialog, then the sheet, before it leaves the screen', async () => {
  mockPath = '/plan';
  const r = await render(<OverlayRouteGuard />);
  mockPath = '/plan/outstanding'; // one move: not a cold entry any more
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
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

test('with history and nothing open the system back is left to the navigators (the previous screen)', async () => {
  mockPath = '/plan';
  const r = await render(<OverlayRouteGuard />);
  mockPath = '/plan/outstanding';
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(backHandler!()).toBe(false);
  expect(mockReplace).not.toHaveBeenCalled();
});

test('with no history (a cold deep link) the system back goes to the logical parent, not out of the app', async () => {
  mockCanGoBack = false;
  mockPath = '/settings/sources/banks';
  await render(<OverlayRouteGuard />);
  expect(backHandler!()).toBe(true);
  expect(mockReplace).toHaveBeenCalledWith('/settings/sources');
});

test('on Today with no history the system back is left alone (the app closes)', async () => {
  mockCanGoBack = false;
  mockPath = '/';
  await render(<OverlayRouteGuard />);
  expect(backHandler!()).toBe(false);
});

test('the first screen of an area opened from another one: the system back returns to where it was opened from', async () => {
  mockPath = '/inbox';
  const r = await render(<OverlayRouteGuard />);
  mockPath = '/plan/fixed';
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(backHandler!()).toBe(true);
  expect(mockNavigate).toHaveBeenCalledWith('/inbox');
});

test('a cold deep link on native (canGoBack true through the tabs): the system back replaces with the logical parent', async () => {
  mockCanGoBack = true;
  mockPath = '/money/leaks';
  await render(<OverlayRouteGuard />);
  expect(backHandler!()).toBe(true);
  expect(mockReplace).toHaveBeenCalledWith('/money');
});
