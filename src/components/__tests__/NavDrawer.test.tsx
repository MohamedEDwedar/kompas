import { act, fireEvent, render } from '@testing-library/react-native';
import { BackHandler, StyleSheet } from 'react-native';
import { NavDrawer } from '../NavDrawer';
import { OverlayHost } from '../OverlayHost';
import { OverlayRouteGuard } from '../OverlayRouteGuard';
import { ScreenHeader } from '../ScreenHeader';
import { TabScreen } from '../TabScreen';
import { useOverlay, sheetIdFromPrototype } from '@/state/overlay';
import { withSafeArea } from '@/test-utils/safeArea';
import { useSession } from '@/state/session';

// Spec 2026-09-27 §2: the side navigation. Rows come from src/navigation/features.ts; badges from the open-task
// count (Task 2) and the unread alert count (the bell's); the current screen's row is selected.
let mockPath = '/';
const calls: string[] = [];
const mockNavigate = jest.fn((r: string) => { calls.push(`navigate ${r}`); });
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ navigate: mockNavigate, push: jest.fn() }) }));
jest.mock('@/hooks/useTasks', () => ({ useOpenTaskCount: () => 4 }));
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 3 }));
// Screen-reader focus (AccessibilityInfo.setAccessibilityFocus on a node's tag; a no-op on web).
const mockFocus = jest.fn();
jest.mock('@/lib/a11yFocus', () => ({ a11yFocus: (n: unknown) => mockFocus(n) }));

const onClose = jest.fn(() => { calls.push('close'); });
beforeEach(() => {
  mockPath = '/';
  calls.length = 0;
  jest.clearAllMocks();
  useSession.setState({ lang: 'nl' });
});
afterAll(() => useSession.setState({ lang: 'en' }));

const rowIds = (r: Awaited<ReturnType<typeof render>>) => r.getAllByTestId(/^drawer-row-/).map((n) => n.props.testID);

test('renders the groups and rows in order with the badges', async () => {
  const r = await render(withSafeArea(<NavDrawer onClose={onClose} instant />));
  expect(r.getAllByTestId(/^drawer-group-/).map((n) => n.props.testID)).toEqual(['drawer-group-money', 'drawer-group-todo', 'drawer-group-tools']);
  expect(r.getByTestId('drawer-group-money')).toHaveTextContent('Geld');
  expect(r.getByTestId('drawer-group-todo')).toHaveTextContent('Te doen & berichten');
  expect(r.getByTestId('drawer-group-tools')).toHaveTextContent('Hulpmiddelen');
  expect(rowIds(r)).toEqual(['drawer-row-index', 'drawer-row-transactions', 'drawer-row-plan', 'drawer-row-insights', 'drawer-row-todo', 'drawer-row-inbox', 'drawer-row-chat', 'drawer-row-scan', 'drawer-row-wishlist', 'drawer-row-what-if', 'drawer-row-settings']);
  expect(r.getByTestId('drawer-row-transactions')).toHaveTextContent('Transacties');
  expect(r.getByTestId('drawer-badge-todo')).toHaveTextContent('4');
  expect(r.getByTestId('drawer-badge-inbox')).toHaveTextContent('3');
  expect(r.queryByTestId('drawer-badge-chat')).toBeNull();
  // The mark + wordmark head the panel.
  expect(r.getByTestId('sheet-panel')).toHaveTextContent(/^Kompas/);
});

test('the current route\'s row is selected', async () => {
  mockPath = '/plan';
  const r = await render(withSafeArea(<NavDrawer onClose={onClose} instant />));
  expect(r.getByTestId('drawer-row-plan').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  expect(r.getByTestId('drawer-row-index').props.accessibilityState).toEqual(expect.objectContaining({ selected: false }));
  expect(r.getByTestId('drawer-row-plan').props.accessibilityRole).toBe('link');
});

test('choosing a row navigates then closes', async () => {
  const r = await render(withSafeArea(<NavDrawer onClose={onClose} instant />));
  await act(async () => { fireEvent.press(r.getByTestId('drawer-row-wishlist')); });
  expect(calls).toEqual(['navigate /plan/wishlist', 'close']);
});

test('choosing the current screen\'s row only closes', async () => {
  const r = await render(withSafeArea(<NavDrawer onClose={onClose} instant />));
  await act(async () => { fireEvent.press(r.getByTestId('drawer-row-index')); });
  expect(calls).toEqual(['close']);
});

test('scrim tap closes', async () => {
  // The scrim sits outside the modal panel, so it is hidden from the accessibility tree (as with Sheet).
  const r = await render(withSafeArea(<NavDrawer onClose={onClose} instant />));
  await act(async () => { fireEvent.press(r.getByTestId('sheet-scrim', { includeHiddenElements: true })); });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('the panel is a modal region; focus moves to the first row on open and back to the menu button on close', async () => {
  const menuButton = { menu: true };
  const r = await render(withSafeArea(<NavDrawer onClose={onClose} instant returnFocus={menuButton} />));
  expect(r.getByTestId('sheet-panel').props.accessibilityViewIsModal).toBe(true);
  expect(mockFocus).toHaveBeenCalledTimes(1);
  expect(mockFocus.mock.calls[0][0]).toBeTruthy(); // the first row (Vandaag)
  expect(mockFocus.mock.calls[0][0]).not.toBe(menuButton);
  await act(async () => { r.unmount(); });
  expect(mockFocus).toHaveBeenLastCalledWith(menuButton);
});

test('after navigating, focus does not go back to the menu button of the screen that was left', async () => {
  const menuButton = { menu: true };
  const r = await render(withSafeArea(<NavDrawer onClose={onClose} instant returnFocus={menuButton} />));
  await act(async () => { fireEvent.press(r.getByTestId('drawer-row-chat')); });
  await act(async () => { r.unmount(); });
  expect(mockFocus).not.toHaveBeenCalledWith(menuButton);
});

test('Arabic: the panel is anchored at the start edge (the right of the screen) and the rows are in Arabic', async () => {
  useSession.setState({ lang: 'ar' });
  const r = await render(withSafeArea(<NavDrawer onClose={onClose} instant />));
  const style = StyleSheet.flatten(r.getByTestId('sheet-panel').props.style);
  expect(style).toEqual(expect.objectContaining({ start: 0, top: 0, bottom: 0 }));
  expect(style.left).toBeUndefined();
  expect(style.right).toBeUndefined();
  // Rounded on its end corners only (the inner edge), whichever side that is.
  expect(style).toEqual(expect.objectContaining({ borderTopEndRadius: expect.any(Number), borderBottomEndRadius: expect.any(Number) }));
  expect(style.borderTopStartRadius).toBeUndefined();
  expect(r.getByTestId('drawer-row-transactions')).toHaveTextContent('المعاملات');
  expect(r.getByTestId('drawer-group-tools')).toHaveTextContent('الأدوات');
});

// Wiring: the drawer is the overlay store's 'menu' sheet (prototype id sh-menu, so `?sheet=sh-menu` opens it for
// the visual gate), drawn in its own start-edge frame rather than the bottom Sheet; the tab roots' header opens it.
test('sh-menu maps to the menu sheet, which OverlayHost draws as the drawer, not a bottom sheet', async () => {
  expect(sheetIdFromPrototype('sh-menu')).toBe('menu');
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const r = await render(withSafeArea(<OverlayHost />));
  await act(async () => { useOverlay.getState().openSheet('menu', undefined, true); });
  expect(r.getByTestId('drawer-row-index')).toBeTruthy();
  expect(r.queryByTestId('sheet-keyboard-box')).toBeNull(); // the bottom Sheet's frame
  await act(async () => { fireEvent.press(r.getByTestId('sheet-scrim', { includeHiddenElements: true })); });
  expect(useOverlay.getState().sheet).toBeNull();
});

test('ScreenHeader with `menu` puts a Menu button first that opens the drawer', async () => {
  useOverlay.setState({ sheet: null });
  const r = await render(withSafeArea(<ScreenHeader title="Plan" menu />));
  const btn = r.getByLabelText('Menu');
  await act(async () => { fireEvent.press(btn); });
  expect(useOverlay.getState().sheet?.id).toBe('menu');
  expect(useOverlay.getState().sheet?.props?.returnFocus).toBeTruthy();
  useOverlay.setState({ sheet: null });
  const plain = await render(withSafeArea(<ScreenHeader title="Plan" />));
  expect(plain.queryByLabelText('Menu')).toBeNull();
});

// Android back and a route change close the drawer the way they close every sheet: OverlayRouteGuard, mounted
// once at the root next to OverlayHost.
test('Android back and a route change close the drawer', async () => {
  let back: (() => boolean) | null = null;
  const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => { back = h as () => boolean; return { remove: () => { back = null; } }; });
  useOverlay.setState({ sheet: null, dialog: null });
  const r = await render(<OverlayRouteGuard />);
  await act(async () => { useOverlay.getState().openSheet('menu'); });
  let handled = false;
  await act(async () => { handled = back!(); });
  expect(handled).toBe(true);
  expect(useOverlay.getState().sheet).toBeNull();
  await act(async () => { useOverlay.getState().openSheet('menu'); });
  mockPath = '/transactions';
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(useOverlay.getState().sheet).toBeNull();
  spy.mockRestore();
});

test('every tab root (TabScreen: Today, Transactions, Plan, Insights) has the menu button, on the sky too', async () => {
  const r = await render(withSafeArea(<TabScreen title="Plan">{null}</TabScreen>));
  expect(r.getByLabelText('Menu')).toBeTruthy();
  const sky = await render(withSafeArea(<TabScreen title="Vandaag" sky="on">{null}</TabScreen>));
  expect(sky.getByLabelText('Menu')).toBeTruthy();
});
