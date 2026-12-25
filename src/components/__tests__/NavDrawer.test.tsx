import { act, fireEvent, render } from '@testing-library/react-native';
import { BackHandler, StyleSheet } from 'react-native';
import { NavDrawer } from '../NavDrawer';
import { OverlayHost } from '../OverlayHost';
import { OverlayRouteGuard } from '../OverlayRouteGuard';
import { ScreenHeader } from '../ScreenHeader';
import { TabScreen } from '../TabScreen';
import { useOverlay, sheetIdFromPrototype } from '@/state/overlay';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { useSession } from '@/state/session';

// Spec 2026-09-27 §2, owner 10 Oct 2026: the side menu. Rows come from src/navigation/features.ts (unique links, the
// groups plain headings that are always open); the current screen's row is selected.
let mockPath = '/';
const calls: string[] = [];
const mockNavigate = jest.fn((r: string) => { calls.push(`navigate ${r}`); });
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useSegments: () => ['(tabs)'], useGlobalSearchParams: () => ({}), useRouter: () => ({ navigate: mockNavigate, push: jest.fn() }) }));
// Screen-reader focus (AccessibilityInfo.setAccessibilityFocus on a node's tag; a no-op on web).
const mockFocus = jest.fn();
jest.mock('@/lib/a11yFocus', () => ({ a11yFocus: (n: unknown) => mockFocus(n) }));

const onClose = jest.fn(() => { calls.push('close'); });
beforeEach(() => {
  mockPath = '/';
  calls.length = 0;
  jest.clearAllMocks();
  useSession.setState({ lang: 'nl', demo: false });
});
afterAll(() => useSession.setState({ lang: 'en' }));

type R = Awaited<ReturnType<typeof render>>;
const rowIds = (r: R) => r.getAllByTestId(/^drawer-row-/).map((n) => n.props.testID.replace('drawer-row-', ''));
const groupIds = (r: R) => r.getAllByTestId(/^drawer-group-[a-z]+$/).map((n) => n.props.testID.replace('drawer-group-', ''));
async function renderDrawer(props: { returnFocus?: unknown } = {}) {
  return render(withSafeArea(<NavDrawer onClose={onClose} instant {...props} />));
}

test('every group is a plain heading and every row is visible at open: nothing collapses', async () => {
  const r = await renderDrawer();
  expect(groupIds(r)).toEqual(['money', 'plan', 'shopping', 'settings']);
  for (const [g, label] of [['money', 'Geld'], ['plan', 'Plan'], ['shopping', 'Winkelen'], ['settings', 'Instellingen']]) {
    const title = r.getByTestId(`drawer-group-${g}`);
    expect(title).toHaveTextContent(label);
    expect(title.props.accessibilityRole).toBe('header');
    expect(title.props.accessibilityState?.expanded).toBeUndefined();
    expect(r.queryByTestId(`drawer-group-chev-${g}`)).toBeNull();
    expect(r.queryByTestId(`drawer-group-badge-${g}`)).toBeNull();
  }
  // Pressing a heading does nothing: no navigation, no close, no row appears or goes.
  await act(async () => { fireEvent.press(r.getByTestId('drawer-group-plan')); });
  expect(calls).toEqual([]);
  expect(rowIds(r)).toEqual(['transactions', 'changed', 'income', 'fixed', 'outstanding', 'budgets', 'savings', 'shared', 'wishlist', 'products', 'shops', 'sources', 'household']);
  // No footer Settings row, no counts.
  expect(r.queryByTestId('drawer-row-settings')).toBeNull();
  expect(r.queryByTestId(/^drawer-badge-/)).toBeNull();
  // The mark + wordmark head the panel.
  expect(r.getByTestId('sheet-panel')).toHaveTextContent(/^Kompas/);
});

test('English: the rows read the target frames\' titles', async () => {
  useSession.setState({ lang: 'en' });
  const r = await renderDrawer();
  const label = (id: string) => r.getByTestId(`drawer-row-${id}`);
  expect(label('changed')).toHaveTextContent('What changed');
  expect(label('savings')).toHaveTextContent('Savings');
  expect(label('wishlist')).toHaveTextContent('Wishes');
  expect(label('shops')).toHaveTextContent('Shops');
  expect(label('household')).toHaveTextContent('Household');
});

// The prototype's pixels (1-head.html `.wordmark` 21/24) stay as they were when the sizes moved to shared components.
test('the wordmark keeps the prototype size', async () => {
  const r = await renderDrawer();
  const word = StyleSheet.flatten(r.getByText('Kompas').props.style);
  expect(word).toMatchObject({ fontSize: 21, lineHeight: 24, letterSpacing: -0.21 });
});

test('the current route\'s row is selected', async () => {
  mockPath = '/plan/budgets';
  const r = await renderDrawer();
  expect(r.getByTestId('drawer-row-budgets').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  expect(r.getByTestId('drawer-row-income').props.accessibilityState).toEqual(expect.objectContaining({ selected: false }));
  expect(r.getByTestId('drawer-row-budgets').props.accessibilityRole).toBe('button');
});

test('choosing a row navigates then closes', async () => {
  const r = await renderDrawer();
  await act(async () => { fireEvent.press(r.getByTestId('drawer-row-transactions')); });
  expect(calls).toEqual(['navigate /money/transactions', 'close']);
});

test('choosing the current screen\'s row only closes', async () => {
  mockPath = '/money/transactions/demo-tx-15';
  const r = await renderDrawer();
  await act(async () => { fireEvent.press(r.getByTestId('drawer-row-transactions')); });
  expect(calls).toEqual(['close']);
});

test('scrim tap closes', async () => {
  // The scrim sits outside the modal panel, so it is hidden from the accessibility tree (as with Sheet).
  const r = await renderDrawer();
  await act(async () => { fireEvent.press(r.getByTestId('sheet-scrim', { includeHiddenElements: true })); });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('the panel is a modal region; focus moves to the first row on open and back to the menu button on close', async () => {
  const menuButton = { menu: true };
  const r = await renderDrawer({ returnFocus: menuButton });
  expect(r.getByTestId('sheet-panel').props.accessibilityViewIsModal).toBe(true);
  expect(mockFocus).toHaveBeenCalledTimes(1);
  expect(mockFocus.mock.calls[0][0].props.testID).toBe('drawer-row-transactions'); // no current row: the first
  expect(mockFocus.mock.calls[0][0]).not.toBe(menuButton);
  await act(async () => { r.unmount(); });
  expect(mockFocus).toHaveBeenLastCalledWith(menuButton);
});

test("focus lands on the current screen's row when there is one", async () => {
  mockPath = '/plan/budgets';
  await renderDrawer();
  expect(mockFocus).toHaveBeenCalledTimes(1);
  expect(mockFocus.mock.calls[0][0].props.testID).toBe('drawer-row-budgets');
});

test("the rows' scroll area is labelled Pages", async () => {
  useSession.setState({ lang: 'en' });
  const r = await renderDrawer();
  expect(r.getByLabelText('Pages')).toBeTruthy();
});

test('after navigating, focus does not go back to the menu button of the screen that was left', async () => {
  const menuButton = { menu: true };
  const r = await renderDrawer({ returnFocus: menuButton });
  await act(async () => { fireEvent.press(r.getByTestId('drawer-row-transactions')); });
  await act(async () => { r.unmount(); });
  expect(mockFocus).not.toHaveBeenCalledWith(menuButton);
});

test('Arabic: the panel is anchored at the start edge (the right of the screen); the labels are in Arabic', async () => {
  useSession.setState({ lang: 'ar' });
  const r = await renderDrawer();
  const style = StyleSheet.flatten(r.getByTestId('sheet-panel').props.style);
  expect(style).toEqual(expect.objectContaining({ start: 0, top: 0, bottom: 0 }));
  expect(style.left).toBeUndefined();
  expect(style.right).toBeUndefined();
  // Rounded on its end corners only (the inner edge), whichever side that is.
  expect(style).toEqual(expect.objectContaining({ borderTopEndRadius: expect.any(Number), borderBottomEndRadius: expect.any(Number) }));
  expect(style.borderTopStartRadius).toBeUndefined();
  expect(r.getByTestId('drawer-row-transactions')).toHaveTextContent('المعاملات');
  expect(r.getByTestId('drawer-group-settings')).toHaveTextContent('الإعدادات');
});

// Wiring: the drawer is the overlay store's 'menu' sheet (prototype id sh-menu, so `?sheet=sh-menu` opens it for
// the visual gate), drawn in its own start-edge frame rather than the bottom Sheet; the area roots' header opens it.
test('sh-menu maps to the menu sheet, which OverlayHost draws as the drawer, not a bottom sheet', async () => {
  expect(sheetIdFromPrototype('sh-menu')).toBe('menu');
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const r = await render(withSafeArea(<OverlayHost />));
  await act(async () => { useOverlay.getState().openSheet('menu', undefined, true); });
  expect(r.getByTestId('drawer-row-transactions')).toBeTruthy();
  expect(r.queryByTestId('sheet-keyboard-box')).toBeNull(); // the bottom Sheet's frame
  await act(async () => { fireEvent.press(r.getByTestId('sheet-scrim', { includeHiddenElements: true })); });
  expect(useOverlay.getState().sheet).toBeNull();
});

test('a pushed screen\'s header has no menu button', async () => {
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
  mockPath = '/money/transactions';
  await act(async () => { r.rerender(<OverlayRouteGuard />); });
  expect(useOverlay.getState().sheet).toBeNull();
  spy.mockRestore();
});

test('every area root (TabScreen) has the menu button, on the sky too', async () => {
  const r = await render(withQueryClient(withSafeArea(<TabScreen title="Plan">{null}</TabScreen>)));
  expect(r.getByLabelText('Menu')).toBeTruthy();
  const sky = await render(withQueryClient(withSafeArea(<TabScreen title="Vandaag" sky="on">{null}</TabScreen>)));
  expect(sky.getByLabelText('Menu')).toBeTruthy();
});
