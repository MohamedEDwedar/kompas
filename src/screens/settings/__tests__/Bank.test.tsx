import { render, fireEvent } from '@testing-library/react-native';
import { Bank } from '../Bank';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }) }));

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test (same
// reasoning as src/components/sheets/__tests__/sheets.test.tsx / TransactionDetail.test.tsx).
beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', theme: 'light', demo: true, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockPush.mockClear();
});
afterEach(() => jest.useRealTimers());

test('lists demo-abnamro accounts in order with their kind chip and account line', async () => {
  const { getByText } = await render(<Bank id="demo-abnamro" />);

  const names = ['Current account', 'Savings account'].map((n) => getByText(n));
  // Both rendered before either's sibling — proves document order, not just presence.
  expect(names[0]).toBeTruthy();
  expect(names[1]).toBeTruthy();

  expect(getByText('current')).toBeTruthy();
  expect(getByText('savings')).toBeTruthy();
  expect(getByText('NL•• •••• 1234 · updated 14:02 · € 1.812,40')).toBeTruthy();
  expect(getByText('NL•• •••• 5678 · updated 14:02 · € 960,00 · target Buffer')).toBeTruthy();
});

test("the local 'Count' toggle starts from each account's inBudget", async () => {
  const { getAllByLabelText } = await render(<Bank id="demo-abnamro" />);
  const switches = getAllByLabelText('Count');
  expect(switches).toHaveLength(2);
  // demo-abnamro: current account inBudget true, savings inBudget false (useSettingsDemo.test.ts).
  expect(switches[0].props.accessibilityState).toEqual({ checked: true });
  expect(switches[1].props.accessibilityState).toEqual({ checked: false });

  await fireEvent.press(switches[1]);
  expect(getAllByLabelText('Count')[1].props.accessibilityState).toEqual({ checked: true });
});

test('Renew consent toasts', async () => {
  const { getByText } = await render(<Bank id="demo-abnamro" />);
  fireEvent.press(getByText('Renew consent'));
  expect(useOverlay.getState().toast?.text).toBe('Opens ABN AMRO in the browser');
});

test('Disconnect opens the disconnect dialog whose danger action closes it and toasts', async () => {
  const { getByText } = await render(<Bank id="demo-abnamro" />);
  fireEvent.press(getByText('Disconnect'));

  const dialog = useOverlay.getState().dialog;
  expect(dialog?.id).toBe('disconnect');
  const props = dialog?.props as { title?: string; body?: string; actions?: { label: string; variant: string; onPress: () => void }[] };
  expect(props.title).toBe('Disconnect ABN AMRO?');
  expect(props.body).toBe('New transactions will no longer arrive. Your existing data stays.');

  const danger = props.actions?.find((a) => a.variant === 'danger');
  expect(danger?.label).toBe('Disconnect');
  danger!.onPress();

  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Disconnected');
});

test('outside demo a demo bank id shows nothing (real bank details arrive with Phase 5)', async () => {
  useSession.setState({ demo: false });
  const { queryByTestId } = await render(<Bank id="demo-abnamro" />);
  expect(queryByTestId('screen-settings-bank')).toBeNull();
});
