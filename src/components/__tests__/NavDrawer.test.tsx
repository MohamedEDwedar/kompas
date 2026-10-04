import { Animated } from 'react-native';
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
import { useDemoDrawerGroups } from '@/state/drawerGroups';

// Spec 2026-09-27 §2: the side navigation. Rows come from src/navigation/features.ts; badges from the open-task
// count (Task 2) and the unread alert count (the bell's); the current screen's row is selected.
let mockPath = '/';
const calls: string[] = [];
const mockNavigate = jest.fn((r: string) => { calls.push(`navigate ${r}`); });
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ navigate: mockNavigate, push: jest.fn() }) }));
jest.mock('@/hooks/useTasks', () => ({ useOpenTaskCount: () => 4 }));
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 3 }));
// The open groups persist in the setting `drawer.groups` (real mode); the demo keeps them in memory only.
const mockDb = { tag: 'db' };
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
let mockSaved: unknown = null;
const mockGetSetting = jest.fn(async (_db: unknown, _key: string) => mockSaved);
const mockSetSetting = jest.fn(async (_db: unknown, _key: string, _v: unknown) => undefined);
jest.mock('@/data/repos/settings', () => ({
  getSetting: (db: unknown, key: string) => mockGetSetting(db, key),
  setSetting: (db: unknown, key: string, v: unknown) => mockSetSetting(db, key, v),
}));
// Screen-reader focus (AccessibilityInfo.setAccessibilityFocus on a node's tag; a no-op on web).
const mockFocus = jest.fn();
jest.mock('@/lib/a11yFocus', () => ({ a11yFocus: (n: unknown) => mockFocus(n) }));
// The OS reduced-motion flag, as useDur reports it (every --dur-* token 0 while it is on).
let mockReducedMotion = false;
jest.mock('@/lib/motion', () => {
  const { dur } = jest.requireActual('@theme');
  return { useDur: (name: string) => (mockReducedMotion ? 0 : dur[name]) };
});

const onClose = jest.fn(() => { calls.push('close'); });
beforeEach(() => {
  mockPath = '/';
  mockSaved = null;
  mockReducedMotion = false;
  calls.length = 0;
  jest.clearAllMocks();
  useSession.setState({ lang: 'nl', demo: false });
  useDemoDrawerGroups.setState({ open: null });
});
afterAll(() => useSession.setState({ lang: 'en' }));

type R = Awaited<ReturnType<typeof render>>;
const rowIds = (r: R) => r.getAllByTestId(/^drawer-row-/).map((n) => n.props.testID.replace('drawer-row-', ''));
const groupIds = (r: R) => r.getAllByTestId(/^drawer-group-[a-z]+$/).map((n) => n.props.testID.replace('drawer-group-', ''));
// Renders the drawer and lets the saved groups load.
async function renderDrawer(props: { returnFocus?: unknown } = {}) {
  const r = await render(withQueryClient(withSafeArea(<NavDrawer onClose={onClose} instant {...props} />)));
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
  return r;
}

// Owner, 27 Sep: categories per purpose, each a collapsible group (task-3b-brief.md).
test('renders the groups in GROUP_ORDER; the default-open groups show their rows, the others don\'t', async () => {
  const r = await renderDrawer();
  expect(groupIds(r)).toEqual(['overview', 'spending', 'plan', 'commitments', 'shopping', 'todo', 'assistant']);
  expect(r.getByTestId('drawer-group-overview')).toHaveTextContent('Overzicht');
  expect(r.getByTestId('drawer-group-spending')).toHaveTextContent('Uitgaven');
  expect(r.getByTestId('drawer-group-plan')).toHaveTextContent('Plannen & sparen');
  expect(r.getByTestId('drawer-group-commitments')).toHaveTextContent('Verplichtingen');
  expect(r.getByTestId('drawer-group-shopping')).toHaveTextContent('Winkelen');
  expect(r.getByTestId('drawer-group-todo')).toHaveTextContent(/^Te doen & berichten/);
  expect(r.getByTestId('drawer-group-assistant')).toHaveTextContent('Assistent');
  // Overzicht, Uitgaven, Te doen & berichten open; the footer row always.
  expect(rowIds(r)).toEqual(['index', 'insights', 'health', 'household', 'transactions', 'scan', 'leaks', 'movers', 'compare', 'todo', 'inbox', 'settings']);
  expect(r.getByTestId('drawer-row-health')).toHaveTextContent('Financiële gezondheid');
  expect(r.getByTestId('drawer-row-scan')).toHaveTextContent('Bonnen scannen');
  expect(r.getByTestId('drawer-row-movers')).toHaveTextContent('Stijgers en dalers');
  expect(r.getByTestId('drawer-badge-todo')).toHaveTextContent('4');
  expect(r.getByTestId('drawer-badge-inbox')).toHaveTextContent('3');
  expect(r.queryByTestId('drawer-badge-index')).toBeNull();
  // An open group shows its rows' counts, not their sum.
  expect(r.queryByTestId('drawer-group-badge-todo')).toBeNull();
  // The mark + wordmark head the panel.
  expect(r.getByTestId('sheet-panel')).toHaveTextContent(/^Kompas/);
  expect(mockGetSetting).toHaveBeenCalledWith(mockDb, 'drawer.groups');
});

// The prototype's pixels (1-head.html `.wordmark` 21/24, `.drawer .badge` 22 high, 11 radius, 7 padding, 12/22 600)
// stay as they were when the sizes moved to tokens and shared components.
test('the wordmark and the count pill keep the prototype sizes', async () => {
  const r = await renderDrawer();
  const word = StyleSheet.flatten(r.getByText('Kompas').props.style);
  expect(word).toMatchObject({ fontSize: 21, lineHeight: 24, letterSpacing: -0.21 });
  const pill = StyleSheet.flatten(r.getByTestId('drawer-badge-todo').props.style);
  expect(pill).toMatchObject({ minWidth: 22, height: 22, paddingHorizontal: 7, borderRadius: 11 });
  const digits = StyleSheet.flatten(r.getByText('4').props.style);
  expect(digits).toMatchObject({ fontSize: 12, lineHeight: 22 });
});

test('a group title is a button with its expanded state', async () => {
  const r = await renderDrawer();
  const plan = r.getByTestId('drawer-group-plan');
  expect(plan.props.accessibilityRole).toBe('button');
  expect(plan.props.accessibilityState).toEqual(expect.objectContaining({ expanded: false }));
  expect(r.getByTestId('drawer-group-overview').props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
});

test('tapping a group title toggles it and saves the open groups in drawer.groups', async () => {
  const r = await renderDrawer();
  await act(async () => { fireEvent.press(r.getByTestId('drawer-group-plan')); });
  expect(r.getByTestId('drawer-group-plan').props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
  expect(rowIds(r)).toEqual(['index', 'insights', 'health', 'household', 'transactions', 'scan', 'leaks', 'movers', 'compare', 'plan', 'budgets', 'income', 'fixed', 'provisions', 'goals', 'what-if', 'todo', 'inbox', 'settings']);
  expect(mockSetSetting).toHaveBeenLastCalledWith(mockDb, 'drawer.groups', ['overview', 'spending', 'plan', 'todo']);
  await act(async () => { fireEvent.press(r.getByTestId('drawer-group-overview')); });
  expect(r.queryByTestId('drawer-row-index')).toBeNull();
  expect(mockSetSetting).toHaveBeenLastCalledWith(mockDb, 'drawer.groups', ['spending', 'plan', 'todo']);
  // Toggling is not navigating: the drawer stays open.
  expect(calls).toEqual([]);
});

test('the saved groups are the ones that open next time', async () => {
  mockSaved = ['plan', 'assistant'];
  const r = await renderDrawer();
  // Overzicht too: Today is the current route.
  expect(rowIds(r)).toEqual(['index', 'insights', 'health', 'household', 'plan', 'budgets', 'income', 'fixed', 'provisions', 'goals', 'what-if', 'chat', 'settings']);
});

test('the current route\'s group opens even when it was saved closed', async () => {
  mockSaved = [];
  mockPath = '/plan/budgets';
  const r = await renderDrawer();
  expect(r.getByTestId('drawer-group-plan').props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
  expect(r.getByTestId('drawer-group-overview').props.accessibilityState).toEqual(expect.objectContaining({ expanded: false }));
  expect(r.getByTestId('drawer-row-budgets').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  expect(rowIds(r)).toEqual(['plan', 'budgets', 'income', 'fixed', 'provisions', 'goals', 'what-if', 'settings']);
  // Opening it for the current route saves nothing; the owner's choice stays as it was.
  expect(mockSetSetting).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(r.getByTestId('drawer-group-todo')); });
  expect(mockSetSetting).toHaveBeenLastCalledWith(mockDb, 'drawer.groups', ['todo']);
  expect(r.getByTestId('drawer-group-plan').props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
  // It can still be closed for this visit.
  await act(async () => { fireEvent.press(r.getByTestId('drawer-group-plan')); });
  expect(r.queryByTestId('drawer-row-budgets')).toBeNull();
  expect(mockSetSetting).toHaveBeenLastCalledWith(mockDb, 'drawer.groups', ['todo']);
});

test('a collapsed group shows the sum of its rows\' counts next to its title', async () => {
  mockSaved = ['overview'];
  const r = await renderDrawer();
  expect(r.getByTestId('drawer-group-badge-todo')).toHaveTextContent('7');
  expect(r.getByTestId('drawer-group-todo')).toHaveTextContent('Te doen & berichten7');
  expect(r.queryByTestId('drawer-badge-todo')).toBeNull();
  // A group without counts shows none.
  expect(r.queryByTestId('drawer-group-badge-plan')).toBeNull();
});

test('the Shopping group lists the built screens: Shopping list (shopping Task 15) and Winkels (stores Task 7)', async () => {
  mockSaved = ['shopping'];
  const r = await renderDrawer();
  expect(rowIds(r)).toEqual(['index', 'insights', 'health', 'household', 'lists', 'stores', 'groceries', 'wishlist', 'settings']);
  expect(r.getByTestId('drawer-row-lists')).toHaveTextContent('Boodschappenlijst');
  expect(r.getByTestId('drawer-row-stores')).toHaveTextContent('Winkels');
});

test('a malformed saved value falls back to the default groups', async () => {
  mockSaved = { plan: true };
  const r = await renderDrawer();
  expect(rowIds(r)).toEqual(['index', 'insights', 'health', 'household', 'transactions', 'scan', 'leaks', 'movers', 'compare', 'todo', 'inbox', 'settings']);
});

test('demo: the open groups live in memory only; no setting is read or written', async () => {
  useSession.setState({ demo: true });
  const r = await renderDrawer();
  await act(async () => { fireEvent.press(r.getByTestId('drawer-group-plan')); });
  expect(r.getByTestId('drawer-row-budgets')).toBeTruthy();
  await act(async () => { r.unmount(); });
  const again = await renderDrawer();
  expect(again.getByTestId('drawer-group-plan').props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
  expect(mockGetSetting).not.toHaveBeenCalled();
  expect(mockSetSetting).not.toHaveBeenCalled();
});

test('the current route\'s row is selected', async () => {
  mockPath = '/plan';
  const r = await renderDrawer();
  expect(r.getByTestId('drawer-row-plan').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  expect(r.getByTestId('drawer-row-index').props.accessibilityState).toEqual(expect.objectContaining({ selected: false }));
  expect(r.getByTestId('drawer-row-plan').props.accessibilityRole).toBe('link');
});

test('choosing a row navigates then closes', async () => {
  const r = await renderDrawer();
  await act(async () => { fireEvent.press(r.getByTestId('drawer-row-leaks')); });
  expect(calls).toEqual(['navigate /insights/leaks', 'close']);
});

test('choosing the current screen\'s row only closes', async () => {
  const r = await renderDrawer();
  await act(async () => { fireEvent.press(r.getByTestId('drawer-row-index')); });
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
  expect(mockFocus.mock.calls[0][0]).toBeTruthy(); // the first row (Vandaag)
  expect(mockFocus.mock.calls[0][0]).not.toBe(menuButton);
  await act(async () => { r.unmount(); });
  expect(mockFocus).toHaveBeenLastCalledWith(menuButton);
});

// Review of 7cef4c9: focus never lands on a row that then disappears. The first focus waits for the saved groups;
// the current route's group is open from the first frame, loading or not.
const focusedId = (i = 0) => (mockFocus.mock.calls[i]?.[0] as { props?: { testID?: string } } | undefined)?.props?.testID;
function holdSaved() {
  let release: (v: unknown) => void = () => {};
  mockGetSetting.mockImplementationOnce(() => new Promise((done) => { release = done; }));
  // react-query hands the result over on a later macrotask: let a few pass.
  return (v: unknown) => act(async () => { release(v); for (let i = 0; i < 3; i++) await new Promise((done) => setTimeout(done, 0)); });
}
test('saved without Overzicht, opened on Today: focus waits for the groups, lands on Vandaag, and Vandaag stays', async () => {
  const load = holdSaved();
  const r = await render(withQueryClient(withSafeArea(<NavDrawer onClose={onClose} instant />)));
  // Loading: Today's group is open already, and nobody has been focused yet.
  expect(r.getByTestId('drawer-row-index')).toBeTruthy();
  expect(mockFocus).not.toHaveBeenCalled();
  await load(['plan']);
  expect(mockFocus).toHaveBeenCalledTimes(1);
  expect(focusedId()).toBe('drawer-row-index');
  expect(r.getByTestId('drawer-row-index')).toBeTruthy();
  expect(rowIds(r)).toEqual(['index', 'insights', 'health', 'household', 'plan', 'budgets', 'income', 'fixed', 'provisions', 'goals', 'what-if', 'settings']);
});

test('saved without Overzicht, opened on Budgetten: the first focused row is the first row shown once the groups are known', async () => {
  mockPath = '/plan/budgets';
  const load = holdSaved();
  const r = await render(withQueryClient(withSafeArea(<NavDrawer onClose={onClose} instant />)));
  expect(r.getByTestId('drawer-row-budgets')).toBeTruthy();
  expect(mockFocus).not.toHaveBeenCalled();
  await load(['assistant']);
  expect(mockFocus).toHaveBeenCalledTimes(1);
  expect(focusedId()).toBe('drawer-row-plan');
  expect(r.getByTestId('drawer-row-plan')).toBeTruthy();
  expect(r.queryByTestId('drawer-row-index')).toBeNull();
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
  expect(r.getByTestId('drawer-group-overview')).toHaveTextContent('نظرة عامة');
  expect(r.getByTestId('drawer-group-plan')).toHaveTextContent('التخطيط والادخار');
});

// The chevron points to the row's inline end while closed (so it is mirrored in Arabic) and turns a quarter to
// point down while open.
const chevTransform = (r: R, g: string) => StyleSheet.flatten(r.getByTestId(`drawer-group-chev-${g}`).props.style)?.transform;
test('the chevron: toward the end while closed, down while open; mirrored in Arabic', async () => {
  const ltr = await renderDrawer();
  expect(chevTransform(ltr, 'plan')).toEqual([{ rotate: '0deg' }]);
  expect(chevTransform(ltr, 'overview')).toEqual([{ rotate: '90deg' }]);
  await act(async () => { ltr.unmount(); });
  useSession.setState({ lang: 'ar' });
  const rtl = await renderDrawer();
  expect(chevTransform(rtl, 'plan')).toEqual([{ scaleX: -1 }, { rotate: '0deg' }]);
  expect(chevTransform(rtl, 'overview')).toEqual([{ scaleX: -1 }, { rotate: '90deg' }]);
});

// 1-head.html `.drawer .drawer-group-title .chev{transition:transform var(--dur-row)}`: the quarter turn eases over
// dur.row (180 ms); with reduced motion (every --dur-* 0) it jumps.
const chevDeg = (r: R, g: string) => parseFloat(String((chevTransform(r, g) as { rotate?: string }[]).find((x) => x.rotate)?.rotate));
// Performance A: the turn runs on the native driver (off the JS thread): the frames happen natively, so the test reads
// the animation each press starts rather than JS-side values.
test('the chevron turns over dur.row when its group opens and closes', async () => {
  const r = await renderDrawer();
  const timing = jest.spyOn(Animated, 'timing');
  jest.useFakeTimers();
  try {
    expect(chevDeg(r, 'plan')).toBe(0);
    await act(async () => { fireEvent.press(r.getByTestId('drawer-group-plan')); });
    expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 1, duration: 180, useNativeDriver: true }));
    await act(async () => { jest.advanceTimersByTime(300); });
    await act(async () => { fireEvent.press(r.getByTestId('drawer-group-plan')); });
    expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 0, duration: 180, useNativeDriver: true }));
    expect(timing).toHaveBeenCalledTimes(2);
  } finally {
    timing.mockRestore();
    jest.useRealTimers();
  }
});

test('with reduced motion the chevron jumps to its turn', async () => {
  mockReducedMotion = true;
  const r = await renderDrawer();
  jest.useFakeTimers();
  try {
    await act(async () => { fireEvent.press(r.getByTestId('drawer-group-plan')); });
    expect(chevDeg(r, 'plan')).toBe(90);
    await act(async () => { fireEvent.press(r.getByTestId('drawer-group-overview')); });
    expect(chevDeg(r, 'overview')).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

// Wiring: the drawer is the overlay store's 'menu' sheet (prototype id sh-menu, so `?sheet=sh-menu` opens it for
// the visual gate), drawn in its own start-edge frame rather than the bottom Sheet; the tab roots' header opens it.
test('sh-menu maps to the menu sheet, which OverlayHost draws as the drawer, not a bottom sheet', async () => {
  expect(sheetIdFromPrototype('sh-menu')).toBe('menu');
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const r = await render(withQueryClient(withSafeArea(<OverlayHost />)));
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
