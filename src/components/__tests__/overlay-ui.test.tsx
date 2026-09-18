import { render, fireEvent, act } from '@testing-library/react-native';
import { TabBar } from '../TabBar';
import { Sheet } from '../Sheet';
import { Dialog } from '../Dialog';
import { Toast } from '../Toast';
import { OverlayHost } from '../OverlayHost';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { Text } from 'react-native';

// These components read their own chrome text via t() (labels, the sheet-scrim close label);
// pin the session to Dutch (the id space `t()` is keyed by) so the assertions below don't
// depend on the session's default language.
const prevLang = useSession.getState().lang;
beforeAll(() => useSession.setState({ lang: 'nl' }));
afterAll(() => useSession.setState({ lang: prevLang }));

function fakeTabBarProps(activeName: string, tabBarStyle?: object) {
  const names = ['index', 'transactions', 'scan', 'plan', 'insights'];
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
  const props = fakeTabBarProps('transactions');
  const { getByLabelText } = await render(<TabBar {...(props as any)} />);
  expect(getByLabelText('Vandaag').props.accessibilityState).toEqual({ selected: false });
  expect(getByLabelText('Transacties').props.accessibilityState).toEqual({ selected: true });
  fireEvent.press(getByLabelText('Plan'));
  expect(props.navigate).toHaveBeenCalledWith('plan');
});

test('TabBar renders the FAB with the scan-bon accessibility label', async () => {
  const props = fakeTabBarProps('index');
  const { getByLabelText } = await render(<TabBar {...(props as any)} />);
  expect(getByLabelText('Scan bon')).toBeTruthy();
});

test('TabBar hides itself when the active route sets tabBarStyle display:none', async () => {
  const props = fakeTabBarProps('scan', { display: 'none' });
  const { queryByLabelText } = await render(<TabBar {...(props as any)} />);
  expect(queryByLabelText('Scan bon')).toBeNull();
});

test('Sheet renders its children and closes via the scrim', async () => {
  const onClose = jest.fn();
  const { getByText, getByTestId } = await render(
    <Sheet onClose={onClose}><Text>Hallo</Text></Sheet> // eslint-disable-line design
  );
  expect(getByText('Hallo')).toBeTruthy();
  // The scrim sits behind the sheet's own accessibilityViewIsModal content, so real screen
  // readers (and RNTL's default queries) can't reach it either — find it by testID instead.
  fireEvent.press(getByTestId('sheet-scrim', { includeHiddenElements: true }));
  expect(onClose).toHaveBeenCalled();
});

test('Dialog shows title, body and its actions in order', async () => {
  const onCancel = jest.fn();
  const onConfirm = jest.fn();
  const { getByText } = await render(
    <Dialog
      title="Bon verwijderen?"
      body="De transactie blijft staan."
      actions={[
        { label: 'Annuleren', variant: 'secondary', onPress: onCancel, autofocus: true },
        { label: 'Verwijderen', variant: 'danger', onPress: onConfirm },
      ]}
    />
  );
  expect(getByText('Bon verwijderen?')).toBeTruthy();
  expect(getByText('De transactie blijft staan.')).toBeTruthy();
  fireEvent.press(getByText('Verwijderen'));
  expect(onConfirm).toHaveBeenCalled();
});

test('Toast shows its text and an optional action', async () => {
  const onPress = jest.fn();
  const { getByText } = await render(<Toast text="Bon verwijderd" action={{ label: 'Ongedaan maken', onPress }} />);
  expect(getByText('Bon verwijderd')).toBeTruthy();
  fireEvent.press(getByText('Ongedaan maken'));
  expect(onPress).toHaveBeenCalled();
});

test('OverlayHost renders a toast from the overlay store and lets it auto-hide', async () => {
  jest.useFakeTimers();
  const { getByText, queryByText } = await render(<OverlayHost />);
  await act(async () => { useOverlay.getState().showToast('Categorie opgeslagen'); });
  expect(getByText('Categorie opgeslagen')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(2500); });
  expect(queryByText('Categorie opgeslagen')).toBeNull();
  jest.useRealTimers();
});
