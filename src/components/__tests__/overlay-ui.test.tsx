import { render, fireEvent, act } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { TabBar } from '../TabBar';
import { Sheet } from '../Sheet';
import { Dialog } from '../Dialog';
import { Toast } from '../Toast';
import { OverlayHost } from '../OverlayHost';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { Keyboard, Platform, StyleSheet, Text } from 'react-native';
import { withSafeArea } from '@/test-utils/safeArea';

// TabBar/Sheet/Toast read useSafeAreaInsets() (task-12c); every render in this file goes through
// withSafeArea (src/test-utils/safeArea.tsx). A non-zero bottom inset exercises the padding/position
// math; 0 mirrors a browser/device with no gesture bar, i.e. most tests in this file.
const withInsets = (ui: ReactNode, bottom: number) => withSafeArea(ui, { bottom });

// These components read their own chrome text via t() (labels, the sheet-scrim close label);
// pin the session to Dutch (the id space `t()` is keyed by) so the assertions below don't
// depend on the session's default language.
const prevLang = useSession.getState().lang;
beforeAll(() => useSession.setState({ lang: 'nl' }));
afterAll(() => useSession.setState({ lang: prevLang }));

function fakeTabBarProps(activeName: string, tabBarStyle?: object) {
  const names = ['index', 'money', 'plan', 'agenda', 'shopping', 'inbox', 'assistant', 'settings', 'scan'];
  const routes = names.map((name) => ({ key: name, name }));
  const descriptors = Object.fromEntries(names.map((name) => [name, { options: name === activeName ? { tabBarStyle } : {} }]));
  const navigate = jest.fn();
  const emit = jest.fn(() => ({ defaultPrevented: false }));
  return {
    state: { routes, index: names.indexOf(activeName) },
    descriptors,
    navigation: { navigate, emit } as any,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    navigate,
  };
}

test('TabBar marks the active route and fires navigate on press', async () => {
  const props = fakeTabBarProps('money');
  const { getByLabelText } = await render(withInsets(<TabBar {...(props as any)} />, 0));
  expect(getByLabelText('Vandaag').props.accessibilityState).toEqual({ selected: false });
  expect(getByLabelText('Geld').props.accessibilityState).toEqual({ selected: true });
  fireEvent.press(getByLabelText('Plan'));
  expect(props.navigate).toHaveBeenCalledWith('plan');
});

test('TabBar on a hidden route highlights its mapped tab and pressing that tab navigates to it', async () => {
  const props = fakeTabBarProps('inbox');
  const { getByLabelText } = await render(withInsets(<TabBar {...(props as any)} />, 0));
  expect(getByLabelText('Vandaag').props.accessibilityState).toEqual({ selected: true });
  fireEvent.press(getByLabelText('Vandaag'));
  expect(props.navigate).toHaveBeenCalledWith('index');
});

test('TabBar does not re-navigate when the pressed tab is the real focused route', async () => {
  const props = fakeTabBarProps('index');
  const { getByLabelText } = await render(withInsets(<TabBar {...(props as any)} />, 0));
  fireEvent.press(getByLabelText('Vandaag'));
  expect(props.navigate).not.toHaveBeenCalled();
});

test('TabBar hides itself when the active route sets tabBarStyle display:none', async () => {
  const props = fakeTabBarProps('scan', { display: 'none' });
  const { queryByLabelText } = await render(withInsets(<TabBar {...(props as any)} />, 0));
  expect(queryByLabelText('Vandaag')).toBeNull();
});

test('TabBar grows its height and bottom padding by the device bottom inset', async () => {
  const props = fakeTabBarProps('index');
  const { getByTestId } = await render(withInsets(<TabBar {...(props as any)} />, 24));
  const style = getByTestId('tab-bar').props.style;
  expect(style.height).toBe(74 + 24);
  expect(style.paddingBottom).toBe(6 + 24);
});

test('Sheet renders its children and closes via the scrim', async () => {
  const onClose = jest.fn();
  const { getByText, getByTestId } = await render(
    withInsets(<Sheet onClose={onClose}><Text>Hallo</Text></Sheet>, 0) // eslint-disable-line design
  );
  expect(getByText('Hallo')).toBeTruthy();
  // The scrim sits behind the sheet's own accessibilityViewIsModal content, so real screen
  // readers (and RNTL's default queries) can't reach it either — find it by testID instead.
  fireEvent.press(getByTestId('sheet-scrim', { includeHiddenElements: true }));
  expect(onClose).toHaveBeenCalled();
});

test('Sheet pads its content bottom by the device bottom inset', async () => {
  const { getByTestId } = await render(
    withInsets(<Sheet onClose={() => {}}><Text>Hallo</Text></Sheet>, 24) // eslint-disable-line design
  );
  const style = getByTestId('sheet-panel').props.style;
  const flat = Array.isArray(style) ? Object.assign({}, ...style) : style;
  expect(flat.paddingBottom).toBe(24 + 24); // space.sheet is 24 (theme/tokens.ts)
});

// Keyboard avoidance (open-items #45): the panel's box ends at the keyboard's top edge, sliding there with the
// keyboard's own duration (iOS) or dur.sheet (Android, whose did-events carry none). The overlay here is 915
// tall at y 0 and the keyboard's top is at 615, so the box ends 300 up.
test.each(['ios', 'android'] as const)('%s: Sheet slides its panel above the keyboard and drops the bottom inset while it is up', async (os) => {
  jest.useFakeTimers();
  const platform = jest.replaceProperty(Platform, 'OS', os);
  const handlers: Record<string, (e?: unknown) => void> = {};
  const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e?: unknown) => void) => {
    handlers[name] = fn;
    return { remove: () => {} };
  }) as never);
  try {
    const { getByTestId } = await render(withInsets(<Sheet onClose={() => {}} instant><Text>Hallo</Text></Sheet>, 24)); // eslint-disable-line design
    const box = () => StyleSheet.flatten(getByTestId('sheet-keyboard-box').props.style).bottom;
    const pad = () => StyleSheet.flatten(getByTestId('sheet-panel').props.style).paddingBottom;
    const [show, hide] = os === 'ios' ? ['keyboardWillShow', 'keyboardWillHide'] : ['keyboardDidShow', 'keyboardDidHide'];
    await act(async () => { fireEvent(getByTestId('sheet-keyboard-box').parent!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 412, height: 915 } } }); });
    expect([box(), pad()]).toEqual([0, 24 + 24]);
    await act(async () => { handlers[show](os === 'ios' ? { endCoordinates: { screenY: 615, height: 300 }, duration: 250 } : { endCoordinates: { screenY: 615, height: 300 } }); });
    expect(pad()).toBe(24); // the gesture area is under the keyboard
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(box()).toBeGreaterThan(0); // mid-slide, not a jump
    expect(box()).toBeLessThan(300);
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(box()).toBe(300);
    await act(async () => { handlers[hide](); });
    await act(async () => { jest.advanceTimersByTime(400); });
    expect([box(), pad()]).toEqual([0, 24 + 24]);
  } finally {
    spy.mockRestore();
    platform.restore();
    jest.useRealTimers();
  }
});

test('Dialog shows title, body and its actions in order', async () => {
  const onCancel = jest.fn();
  const onConfirm = jest.fn();
  const { getByText, getAllByText } = await render(
    <Dialog
      title="Bon verwijderen?"
      body="De transactie blijft staan."
      actions={[
        { label: 'Annuleren', variant: 'secondary', onPress: onCancel, autofocus: true },
        { label: 'Verwijderen', variant: 'danger', onPress: onConfirm },
      ]}
    />
  );
  // getAllByText walks the tree in document order: title, body, then the actions left to right.
  const order = getAllByText(/^(Bon verwijderen\?|De transactie blijft staan\.|Annuleren|Verwijderen)$/).map((el) => el.props.children);
  expect(order).toEqual(['Bon verwijderen?', 'De transactie blijft staan.', 'Annuleren', 'Verwijderen']);
  fireEvent.press(getByText('Verwijderen'));
  expect(onConfirm).toHaveBeenCalled();
});

// C8: what the owner is asked to decide on stands first (what is owed), and a second paragraph may follow the body.
test('Dialog reads its lead, its body and what comes with it, in that order', async () => {
  const { getAllByText } = await render(<Dialog title="Leave?" lead="Sara owes you" body="It is gone." more="Not in a backup." actions={[{ label: 'Cancel', variant: 'secondary', onPress: () => {} }]} />);
  expect(getAllByText(/^(Leave\?|Sara owes you|It is gone\.|Not in a backup\.)$/).map((n) => n.children[0])).toEqual(['Leave?', 'Sara owes you', 'It is gone.', 'Not in a backup.']);
});

// task-5-brief.md: Dialog gains an optional `children` slot, rendered between body and actions
// (dlg-mail's Gmail/Outlook/IMAP row picker).
test('Dialog renders its children between the body and the actions', async () => {
  const { getByText } = await render(
    <Dialog
      title="Mailbox toevoegen"
      body="Alleen lezen."
      actions={[{ label: 'Annuleren', variant: 'secondary', onPress: () => {} }]}
    >
      <Text>Gmail</Text>{/* eslint-disable-line design */}
    </Dialog>
  );
  expect(getByText('Gmail')).toBeTruthy();
});

test('Toast shows its text and an optional action', async () => {
  const onPress = jest.fn();
  const { getByText } = await render(withInsets(<Toast text="Bon verwijderd" action={{ label: 'Ongedaan maken', onPress }} />, 0));
  expect(getByText('Bon verwijderd')).toBeTruthy();
  fireEvent.press(getByText('Ongedaan maken'));
  expect(onPress).toHaveBeenCalled();
});

test('OverlayHost renders a toast from the overlay store and lets it auto-hide', async () => {
  jest.useFakeTimers();
  const { getByText, queryByText } = await render(withInsets(<OverlayHost />, 0));
  await act(async () => { useOverlay.getState().showToast('Categorie opgeslagen'); });
  expect(getByText('Categorie opgeslagen')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(2500); });
  expect(queryByText('Categorie opgeslagen')).toBeNull();
  jest.useRealTimers();
});
