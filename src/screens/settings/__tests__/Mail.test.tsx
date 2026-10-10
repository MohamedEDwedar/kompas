import type { ReactElement } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { Mail } from '../Mail';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertMailAccount, upsertSender } from '@/data/repos/mail';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockDisconnect = jest.fn(async (_db: unknown, _id: number) => undefined);
const mockConnect = jest.fn(async () => ({ accountId: 1 }));
let mockConfigured = false;
jest.mock('@/integrations/mail/oauth', () => ({
  disconnectMailbox: (db: unknown, id: number) => mockDisconnect(db, id),
  useConnectMailbox: () => mockConnect,
  mailConfigured: () => mockConfigured,
}));

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test.
beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  mockBack.mockClear();
  useSession.setState({ lang: 'en', demo: true });
  mockDb = makeTestDb().db;
  mockConfigured = false;
  mockDisconnect.mockClear();
  mockConnect.mockClear();
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterEach(() => jest.useRealTimers());

// Settings -> Sources -> E-mail (C2 settings-mail): the mailbox set-up, then the sender chips and list.
test('shows the header, title, the one mailbox and the sender chips', async () => {
  const { getByTestId, getByText, queryByText } = await render(withQueryClient(<Mail />));
  expect(getByTestId('screen-settings-mail')).toBeTruthy();
  expect(getByText('Sources')).toBeTruthy();
  expect(getByText('E-mail')).toBeTruthy();
  expect(getByText('Gmail · m•••••@gmail.com')).toBeTruthy();
  expect(getByText('connected')).toBeTruthy(); // mailbox chip
  expect(getByText('Active · 12')).toBeTruthy();
  expect(getByText('bol.com')).toBeTruthy();
  expect(queryByText('Senders')).toBeNull();
  await fireEvent.press(getByText('Proposed · 2'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/email/senders');
});

// Mail.tsx doesn't mount OverlayHost itself (that's the app root's job — same as ReceiptDetail's
// delete-receipt dialog test), so the dialog's `children` (the Gmail/Outlook/IMAP picker) is rendered
// on its own here; its row onPress handlers close over the real useOverlay store either way.
test('"Add" opens the mail dialog; Gmail row closes it and toasts', async () => {
  const { getByText } = await render(withQueryClient(<Mail />));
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
  const { getByText } = await render(withQueryClient(<Mail />));
  await fireEvent.press(getByText('Disconnect'));
  const dialog = useOverlay.getState().dialog;
  expect(dialog?.id).toBe('mail-disconnect');
  const props = dialog?.props as { actions: { label: string; onPress: () => void }[] };
  await act(async () => props.actions[1].onPress()); // "Disconnect"
  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Mailbox disconnected');
});

test('outside demo: no mailbox or senders yet, "Nothing yet" and zero counts', async () => {
  useSession.setState({ demo: false });
  const { findAllByText, getByText, queryByText } = await render(withQueryClient(<Mail />));
  expect(await findAllByText('Nothing yet')).toHaveLength(2);
  expect(queryByText('bol.com')).toBeNull();
  expect(getByText('Active · 0')).toBeTruthy();
});

// Phase 6c Task 3: the connected mailbox and its senders from the database.
test('outside demo: the connected mailbox, its last sync and the active-sender count', async () => {
  useSession.setState({ demo: false });
  await insertMailAccount(mockDb, { provider: 'gmail_api', address: 'mohamed@gmail.com', display: 'm•••••@gmail.com', status: 'connected', secretRef: 'mail.token.1', lastSync: new Date().toISOString(), createdAt: '' });
  await upsertSender(mockDb, { addressPattern: 'noreply@bol.com', displayName: 'bol.com', kindHint: 'purchase', status: 'active', seeded: 1 }, '');
  await upsertSender(mockDb, { addressPattern: '*@klarna.com', displayName: 'Klarna', kindHint: 'bnpl', status: 'active', seeded: 1 }, '');
  await upsertSender(mockDb, { addressPattern: 'info@thuisbezorgd.nl', displayName: 'Thuisbezorgd', kindHint: null, status: 'proposed', seeded: 0 }, '');
  const { findByText, getByText } = await render(withQueryClient(<Mail />));
  expect(await findByText('Gmail · m•••••@gmail.com')).toBeTruthy();
  expect(getByText(/^read-only · last sync \d\d:\d\d$/)).toBeTruthy();
  expect(getByText('Active · 2')).toBeTruthy();
  await fireEvent.press(getByText('Disconnect'));
  const dlg = useOverlay.getState().dialog?.props as { actions: { label: string; onPress: () => void }[] };
  await act(async () => { dlg.actions.find((a) => a.label === 'Disconnect')!.onPress(); });
  expect(mockDisconnect).toHaveBeenCalledWith(mockDb, 1);
  expect(useOverlay.getState().toast?.text).toBe('Mailbox disconnected');
});

test('outside demo, without an OAuth client id, adding a mailbox says it is not set up yet', async () => {
  useSession.setState({ demo: false });
  const { findByText, getByText } = await render(withQueryClient(<Mail />));
  await findByText('Active · 0');
  await fireEvent.press(getByText('Add'));
  const props = useOverlay.getState().dialog?.props as { children: ReactElement };
  const inDialog = await render(props.children);
  await act(async () => { fireEvent.press(inDialog.getByText('Gmail')); });
  expect(mockConnect).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Mail connection is not set up yet.');
});

test('outside demo, with a client id, Gmail runs the connect flow and says it is connected', async () => {
  useSession.setState({ demo: false });
  mockConfigured = true;
  const { findByText, getByText } = await render(withQueryClient(<Mail />));
  await findByText('Active · 0');
  await fireEvent.press(getByText('Add'));
  const props = useOverlay.getState().dialog?.props as { children: ReactElement };
  const inDialog = await render(props.children);
  await act(async () => { fireEvent.press(inDialog.getByText('Gmail')); });
  expect(mockConnect).toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Gmail connected, read-only');
});

test('the add dialog has one row per listed provider, each connecting through its own hook', async () => {
  useSession.setState({ demo: false });
  mockConfigured = true;
  const { findByText, getByText } = await render(withQueryClient(<Mail />));
  await findByText('Active · 0');
  await fireEvent.press(getByText('Add'));
  const props = useOverlay.getState().dialog?.props as { children: ReactElement };
  const inDialog = await render(props.children);
  expect(inDialog.getByText('Gmail')).toBeTruthy();
  await act(async () => { fireEvent.press(inDialog.getByText('Outlook / Microsoft 365')); });
  expect(mockConnect).toHaveBeenCalledTimes(1);
  expect(useOverlay.getState().toast?.text).toBe('Outlook connected, read-only');
});
