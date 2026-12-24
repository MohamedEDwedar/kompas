import { act, render } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import { OverlayRouteGuard } from '../OverlayRouteGuard';
import { useOverlay } from '@/state/overlay';
import { resetBackTrail } from '@/navigation/goBack';

// Owner report (27 Sep): going back left a sheet or dialog open over the previous screen. A sheet belongs to
// the screen it was opened on; leaving that screen (header back, system back, web back) closes it.
let mockPath = '/plan/outstanding';
let mockCanGoBack = true;
let mockSegments: string[] = ['(tabs)'];
const mockReplace = jest.fn();
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useSegments: () => mockSegments, useGlobalSearchParams: () => ({}), router: { canGoBack: () => mockCanGoBack, replace: (h: string) => mockReplace(h), navigate: (h: string) => mockNavigate(h) } }));
let backHandler: (() => boolean) | null = null;
beforeEach(() => {
  mockPath = '/plan/outstanding';
  mockCanGoBack = true;
  mockSegments = ['(tabs)'];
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
  mockPath = '/money/changed';
  await render(<OverlayRouteGuard />);
  expect(backHandler!()).toBe(true);
  expect(mockReplace).toHaveBeenCalledWith('/money');
});

// Observed on the kompas-p8 emulator (release build, 10 Oct): on a native cold deep link the router first reports its placeholder
// location ('/' with no segments) before the navigator has a state, then the link. Taken as a move from Today, the placeholder made
// back go to Today (Money's "origin"), and back from Today re-open the link through the tabs' history.
test('a native cold deep link: the placeholder location before the link is not a move from Today', async () => {
  mockPath = '/';
  mockSegments = [];
  const r = await render(<OverlayRouteGuard />);
  mockPath = '/money/changed';
  mockSegments = ['(tabs)', 'money', 'changed'];
  mockCanGoBack = false; // the Money stack holds only What changed and the tabs' history only Money
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(backHandler!()).toBe(true);
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/money');
});

test('a plain native cold start: the placeholder, then Today; the system back closes the app', async () => {
  mockPath = '/';
  mockSegments = [];
  mockCanGoBack = false;
  const r = await render(<OverlayRouteGuard />);
  mockSegments = ['(tabs)'];
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(backHandler!()).toBe(false);
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
});

test('back up a cold deep link: What changed, Money, Today, then out of the app (each parent is a cold entry too)', async () => {
  mockPath = '/money/changed';
  mockCanGoBack = false;
  const r = await render(<OverlayRouteGuard />);
  expect(backHandler!()).toBe(true);
  expect(mockReplace).toHaveBeenLastCalledWith('/money');
  mockPath = '/money';
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(backHandler!()).toBe(true);
  expect(mockReplace).toHaveBeenLastCalledWith('/');
  mockPath = '/';
  mockCanGoBack = true; // replacing with Today from another tab is a tab jump: the tabs' history now holds Money
  const exit = jest.spyOn(BackHandler, 'exitApp').mockImplementation(() => {});
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(backHandler!()).toBe(true);
  expect(exit).toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
});
