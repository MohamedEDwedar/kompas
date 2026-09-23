import type { ReactElement } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { Mail } from '../Mail';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test.
beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  mockBack.mockClear();
  useSession.setState({ lang: 'en', demo: true });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterEach(() => jest.useRealTimers());

test('shows the header, title, the one mailbox and the five senders in prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await render(<Mail />);
  expect(getByTestId('screen-settings-mail')).toBeTruthy();
  expect(getByText('Settings')).toBeTruthy();
  expect(getByText('E-mail')).toBeTruthy();
  expect(getByText('Gmail · m•••••@gmail.com')).toBeTruthy();
  expect(getByText('connected')).toBeTruthy(); // mailbox chip

  // Behavioural order test (D3 ruling 3) — SenderRow order from the mail model.
  const senders = ['bol.com', 'Klarna', 'Coolblue', 'Netflix', 'Tikkie'];
  const found = getAllByText(new RegExp(`^(${senders.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(senders);
  expect(getByText('… 7 more')).toBeTruthy();
});

test('"Proposed" filter chip pushes the mail plan-confirm route', async () => {
  const { getByText } = await render(<Mail />);
  await fireEvent.press(getByText('Proposed · 2'));
  expect(mockPush).toHaveBeenCalledWith('/plan/confirm?filter=mail');
});

// Mail.tsx doesn't mount OverlayHost itself (that's the app root's job — same as ReceiptDetail's
// delete-receipt dialog test), so the dialog's `children` (the Gmail/Outlook/IMAP picker) is rendered
// on its own here; its row onPress handlers close over the real useOverlay store either way.
test('"Add" opens the mail dialog; Gmail row closes it and toasts', async () => {
  const { getByText } = await render(<Mail />);
  await fireEvent.press(getByText('Add'));
  const dialog = useOverlay.getState().dialog;
  expect(dialog?.id).toBe('mail');
  const props = dialog?.props as { children: ReactElement };
  const { getByText: getByTextInDialog } = await render(props.children);
  await fireEvent.press(getByTextInDialog('Gmail'));
  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Gmail connected, read-only');
});

test('"Disconnect" opens the disconnect dialog; confirming closes it and toasts', async () => {
  const { getByText } = await render(<Mail />);
  await fireEvent.press(getByText('Disconnect'));
  const dialog = useOverlay.getState().dialog;
  expect(dialog?.id).toBe('mail-disconnect');
  const props = dialog?.props as { actions: { label: string; onPress: () => void }[] };
  await act(async () => props.actions[1].onPress()); // "Disconnect"
  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Mailbox disconnected');
});

test('outside demo: no demo mailbox or senders, "Nothing yet" and zero counts', async () => {
  useSession.setState({ demo: false });
  const { getAllByText, getByText, queryByText } = await render(<Mail />);
  expect(queryByText('Gmail · m•••••@gmail.com')).toBeNull();
  expect(queryByText('bol.com')).toBeNull();
  expect(getAllByText('Nothing yet')).toHaveLength(2);
  expect(getByText('0 active')).toBeTruthy();
  expect(getByText('Active · 0')).toBeTruthy();
});

// Closeout C: outside demo the add-mailbox dialog offers the providers but connects nothing yet (6c),
// so no row claims a connected mailbox, and no disconnect dialog is reachable without a mailbox.
test('outside demo the mailbox dialogs show no demo mailbox and claim no connection', async () => {
  useSession.setState({ demo: false });
  const { getByText, queryByText } = await render(<Mail />);
  expect(queryByText('Disconnect')).toBeNull();
  await fireEvent.press(getByText('Add'));
  const props = useOverlay.getState().dialog?.props as { children: ReactElement; body: string };
  const inDialog = await render(props.children);
  expect(inDialog.queryByText(/m•••••@gmail\.com/)).toBeNull();
  await fireEvent.press(inDialog.getByText('Gmail'));
  expect(useOverlay.getState().toast?.text).toBe('Not available yet');
});
