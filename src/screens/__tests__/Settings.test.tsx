import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Ai } from '../settings/Ai';
import { Import } from '../settings/Import';
import { ImportBank } from '../settings/ImportBank';
import { Backup } from '../settings/Backup';
import { historyBody } from '@/i18n/compose';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { settings } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { createHouseholdRow } from '@/sharing/repo';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

// Ai/Import/Backup are all fixture-backed (hooks/settings/* read src/data/demo/fixture.ts directly,
// no db) — same reasoning as src/screens/__tests__/Chat.test.tsx, no data-hook mocks needed.
const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = { bank: 'abnamro' };
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }), useLocalSearchParams: () => mockParams, Redirect: () => null }));
// The real import (document picker + service) is mocked; the service has its own test.
const mockImport = jest.fn();
jest.mock('@/hooks/useImport', () => ({ useImport: () => mockImport() }));
// Phase 1 Task 10: the backup actions (SAF picker, keystore, service) are mocked; the service has its own test.
const mockBackupList = jest.fn((): unknown => undefined);
const mockActions = { chooseFolder: jest.fn(async () => undefined), backupNow: jest.fn(async (_i: boolean) => ({ made: { bytes: 4_200_000 } }) as unknown), pickRestoreFile: jest.fn(async () => null as unknown) };
jest.mock('@/hooks/useBackup', () => ({ useBackupList: () => mockBackupList(), useBackupActions: () => mockActions, useKeepHistory: () => async () => false }));

beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  mockBack.mockClear();
  mockImport.mockReturnValue({ progress: null, pick: jest.fn() });
  mockParams = { bank: 'abnamro' };
  useSession.setState({ lang: 'en', demo: true, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterEach(() => jest.useRealTimers());

describe('Ai', () => {
  test('renders the one-line intro, the two choices and what each service receives; the demo model is DeepSeek · deepseek-chat', async () => {
    const { getByTestId, getByText, queryByText } = await render(withQueryClient(<Ai />));
    expect(getByTestId('screen-settings-ai')).toBeTruthy();
    expect(getByText('Assistant')).toBeTruthy();
    // Oct 2026: one line up top; what goes to TypeSafe and what to the owner's model is its own card.
    expect(getByText('Two AI helpers sort and explain your money. Neither sees account numbers.')).toBeTruthy();
    expect(getByText('What is sent')).toBeTruthy();
    expect(getByText('Shop and item names, cleaned-up descriptions and amounts')).toBeTruthy();
    expect(getByText('Shop and item names, receipt photos, the mail you chose and the figures the Assistant needs')).toBeTruthy();
    expect(queryByText(/Kompas only sends shop names/)).toBeNull();
    expect(getByText('Sorting')).toBeTruthy();
    expect(getByText('Answers')).toBeTruthy();
    expect(getByText('DeepSeek · deepseek-chat')).toBeTruthy();
    // Task 4b: no per-task rows and no provider key field on the screen any more.
    for (const gone of ['Categorise', 'Read receipts', 'Ollama (LAN)', 'OpenRouter · gemini-flash', 'sk-••••••••••••••••4f2a']) expect(queryByText(gone)).toBeNull();
  });

  test('the model row opens ProviderPicker for the smart assistant (ai.default)', async () => {
    const { getByText } = await render(withQueryClient(<Ai />));
    await fireEvent.press(getByText('Provider and model'));
    expect(useOverlay.getState().sheet).toEqual({ id: 'provider', props: { task: 'default' } });
  });

  test('Test opens the AiTest sheet', async () => {
    const { getByText } = await render(withQueryClient(<Ai />));
    await fireEvent.press(getByText('Test the model'));
    expect(useOverlay.getState().sheet?.id).toBe('ai-test');
  });

  test('back returns to the hub', async () => {
    const { getByText } = await render(withQueryClient(<Ai />));
    await fireEvent.press(getByText('Settings'));
    expect(mockBack).toHaveBeenCalled();
  });
});

describe('Import', () => {
  test('the bank list: what an import does, the 3-month advice, Bank connect banks and another bank', async () => {
    const { getByTestId, getByText } = await render(withQueryClient(<Import />));
    expect(getByTestId('screen-settings-import')).toBeTruthy();
    expect(getByText('Statement import')).toBeTruthy();
    expect(getByText('Import at least 3 months')).toBeTruthy();
    for (const b of ['ABN AMRO', 'ING', 'Rabobank', 'bunq', 'Revolut', 'Triodos', 'ASN Bank', 'Other bank']) expect(getByText(b)).toBeTruthy();
    await fireEvent.press(getByText('ING'));
    expect(mockPush).toHaveBeenCalledWith('/settings/sources/import/ing');
  });
});

describe('ImportBank', () => {
  test('the demo summary state is its own screen (routes.json settings-import-done)', async () => {
    mockParams = { bank: 'abnamro' };
    useSession.setState({ demo: true, state: 'done' });
    try {
      const { getByTestId } = await render(withQueryClient(<ImportBank />));
      expect(getByTestId('screen-settings-import-done')).toBeTruthy();
    } finally { useSession.setState({ demo: false, state: null }); }
  });
  test('a bank steps, the shared last step and the file button', async () => {
    mockParams = { bank: 'ing' };
    const { getByTestId, getByText } = await render(withQueryClient(<ImportBank />));
    expect(getByTestId('screen-settings-import-bank')).toBeTruthy();
    expect(getByText('On a computer, log in to Mijn ING.')).toBeTruthy();
    expect(getByText('Send the file to this phone, by e-mail or a cloud folder. A ZIP is fine.')).toBeTruthy();
    expect(getByText('Choose files')).toBeTruthy();
  });

  test('the demo import reads two files, then shows the summary and goes to Today', async () => {
    const { getByText, queryByText } = await render(withQueryClient(<ImportBank />));
    await fireEvent.press(getByText('Choose files'));
    expect(getByText('Reading file 1 of 2…')).toBeTruthy();
    await act(async () => { jest.advanceTimersByTime(1200); });
    expect(getByText('421 new · 96 already imported')).toBeTruthy();
    expect(getByText('Assigning categories…')).toBeTruthy();
    await act(async () => { jest.advanceTimersByTime(1200); });
    expect(getByText('ABN AMRO •••• 1234')).toBeTruthy();
    expect(getByText('1 Jun – 30 Sep 2026 · 508 transactions')).toBeTruthy();
    expect(getByText('Rekeningoverzicht.pdf')).toBeTruthy();
    expect(getByText('Not a bank statement')).toBeTruthy();
    expect(getByText('Categories assigned · 23 to review · 8 fixed costs found')).toBeTruthy();
    expect(queryByText('Choose files')).toBeNull();
    await fireEvent.press(getByText('To Today'));
    expect(mockPush).toHaveBeenCalledWith('/');
  });

  // Outside demo the button runs the real import (useImport, its own service test); the screen follows its stages.
  test('outside demo: progress per file, then the real summary; under 3 months it warns', async () => {
    useSession.setState({ demo: false });
    const pick = jest.fn(async () => undefined);
    mockImport.mockReturnValue({ progress: null, pick });
    const view = await render(withQueryClient(<ImportBank />));
    await fireEvent.press(view.getByText('Choose files'));
    expect(pick).toHaveBeenCalled();
    mockImport.mockReturnValue({ progress: { stage: 'reading', file: 3, files: 98 }, pick });
    await view.rerender(withQueryClient(<ImportBank />));
    expect(view.getByText('Reading file 3 of 98…')).toBeTruthy();
    const summary = { files: [{ name: 'x.STA', error: null, rows: 31 }], accounts: [{ iban: 'NL91ABNA0417164300', from: '2026-09-01', to: '2026-09-30', rows: 31, inCents: 10000, outCents: 2550 }], newCount: 31, dupCount: 0 };
    mockImport.mockReturnValue({ progress: { stage: 'done', summary, categorised: 31, toReview: 2, fixedFound: 1, skippedLlm: null }, pick });
    await view.rerender(withQueryClient(<ImportBank />));
    expect(view.getByText('31 new · 0 already imported')).toBeTruthy();
    expect(view.getByText('ABN AMRO •••• 4300')).toBeTruthy();
    expect(view.getByText('In €100.00 · out €25.50')).toBeTruthy();
    expect(view.getByText('Less than 3 months imported')).toBeTruthy();
    expect(view.getByText('Categories assigned · 2 to review · 1 fixed costs found')).toBeTruthy();
  });

  test('outside demo: no file could be read names each file and why', async () => {
    useSession.setState({ demo: false });
    const summary = { files: [{ name: 'photo.jpg', error: 'unknown-format', rows: 0 }, { name: 'cut.xml', error: 'malformed', rows: 0 }], accounts: [], newCount: 0, dupCount: 0 };
    mockImport.mockReturnValue({ progress: { stage: 'error', code: 'unknown-format', summary }, pick: jest.fn() });
    const { getByText, getAllByText, queryByText } = await render(withQueryClient(<ImportBank />));
    expect(getAllByText('Not a bank statement')).toHaveLength(2); // the banner's reason, and photo.jpg's row
    expect(getByText('photo.jpg')).toBeTruthy();
    expect(getByText('Damaged or incomplete file')).toBeTruthy();
    expect(queryByText('To Today')).toBeNull();
  });

  // U4: an error is a message with the steps and the button still there, never a blank screen.
  test.each([['read', 'Could not be read'], ['malformed', 'Damaged or incomplete file']] as const)('outside demo: the %s error says what happened and keeps Choose files', async (code, text) => {
    useSession.setState({ demo: false });
    const pick = jest.fn(async () => undefined);
    mockImport.mockReturnValue({ progress: { stage: 'error', code, summary: { files: [], accounts: [], newCount: 0, dupCount: 0 } }, pick });
    const { getByText } = await render(withQueryClient(<ImportBank />));
    expect(getByText('Nothing was imported')).toBeTruthy();
    expect(getByText(text)).toBeTruthy();
    expect(getByText('On a computer, log in to ABN AMRO Internet Banking.')).toBeTruthy();
    await fireEvent.press(getByText('Choose files'));
    expect(pick).toHaveBeenCalledTimes(1);
  });

  test('outside demo: after Done a second batch can be chosen', async () => {
    useSession.setState({ demo: false });
    const pick = jest.fn(async () => undefined);
    const summary = { files: [{ name: 'x.STA', error: null, rows: 31 }], accounts: [{ iban: 'NL91ABNA0417164300', from: '2026-01-01', to: '2026-09-30', rows: 31, inCents: 10000, outCents: 2550 }], newCount: 31, dupCount: 0 };
    mockImport.mockReturnValue({ progress: { stage: 'done', summary, categorised: 31, toReview: 2, fixedFound: 1, skippedLlm: null }, pick });
    const { getByText } = await render(withQueryClient(<ImportBank />));
    await fireEvent.press(getByText('Choose more files'));
    expect(pick).toHaveBeenCalledTimes(1);
  });
});

describe('Backup', () => {
  test('renders folder, passphrase, receipts switch and the backup history', async () => {
    const { getByTestId, getByText } = await render(withQueryClient(<Backup />));
    expect(getByTestId('screen-settings-backup')).toBeTruthy();
    expect(getByText('Folder')).toBeTruthy();
    expect(getByText('Downloads/Kompas')).toBeTruthy();
    expect(getByText('Passphrase')).toBeTruthy();
    expect(getByText('set')).toBeTruthy();
    expect(getByText('Include receipts')).toBeTruthy();
    expect(getByText('today 14:02')).toBeTruthy();
    expect(getByText('4.2 MB')).toBeTruthy();
    expect(getByText('yesterday 14:00')).toBeTruthy();
    expect(getByText('11 Sep')).toBeTruthy();
  });

  // Review fix (d3-t6 round 1, item 3): the folder path is a technical string, so it renders through
  // LtrText and stays left-to-right even in Arabic. A plain Txt/ListRow value would fail this.
  test('the folder path renders LTR', async () => {
    useSession.setState({ lang: 'ar' });
    const { getByText } = await render(withQueryClient(<Backup />));
    expect(StyleSheet.flatten(getByText('Downloads/Kompas').props.style)).toEqual(expect.objectContaining({ writingDirection: 'ltr' }));
  });

  test('Back up now toasts', async () => {
    const { getByText } = await render(withQueryClient(<Backup />));
    await fireEvent.press(getByText('Back up now'));
    expect(useOverlay.getState().toast?.text).toBe('Backup made, 4.2 MB');
  });

  test('Restore opens the confirm dialog; confirming closes it and toasts', async () => {
    const { getByText } = await render(withQueryClient(<Backup />));
    await fireEvent.press(getByText('Restore'));
    const dialog = useOverlay.getState().dialog;
    expect(dialog?.id).toBe('restore');
    const props = dialog?.props as { title: string; body: string; actions: { label: string; onPress: () => void }[] };
    expect(props.title).toBe('Restore backup?');
    expect(props.body).toBe('This replaces all data on this phone with the backup from yesterday 14:00.');
    expect(props.actions[0].label).toBe('Cancel');
    expect(props.actions[1].label).toBe('Restore');
    await act(async () => { props.actions[1].onPress(); });
    expect(useOverlay.getState().dialog).toBeNull();
    expect(useOverlay.getState().toast?.text).toBe('Restored');
  });

  test('Keep history: a shorter window asks first and names the cut-off day; Dutch goes through its rule', async () => {
    const { getByText } = await render(withQueryClient(<Backup />));
    await fireEvent.press(getByText('1 year'));
    const dialog = useOverlay.getState().dialog;
    expect(dialog?.id).toBe('history');
    const props = dialog?.props as { title: string; body: string; actions: { label: string; autofocus?: boolean; onPress: () => void }[] };
    expect(props.title).toBe('Remove history older than 1 year?');
    expect(props.body).toMatch(/^Transactions and receipts from before \d{1,2} [A-Z][a-z]{2} \d{4} are removed from this phone\. A backup keeps them\.$/);
    expect(props.actions.map((a) => [a.label, !!a.autofocus])).toEqual([['Cancel', true], ['Remove', false]]);
    await act(async () => { props.actions[1].onPress(); });
    expect(useOverlay.getState().toast?.text).toBe('History removed');
    expect(historyBody('2025-10-03', 'nl')).toBe('Transacties en bonnen van vóór 3 okt 2025 worden van deze telefoon verwijderd. Een back-up bewaart ze.');
  });

  test('Restore dialog Cancel just closes', async () => {
    const { getByText } = await render(withQueryClient(<Backup />));
    await fireEvent.press(getByText('Restore'));
    const props = useOverlay.getState().dialog?.props as { actions: { onPress: () => void }[] };
    await act(async () => { props.actions[0].onPress(); });
    expect(useOverlay.getState().dialog).toBeNull();
    expect(useOverlay.getState().toast).toBeNull();
  });
});

// Closeout B: the AI screen on a real (non-demo) database.
describe('Ai outside demo', () => {
  beforeEach(() => { jest.useRealTimers(); mockDb = makeTestDb().db; useSession.setState({ demo: false }); });

  test('nothing configured: the model reads "Nothing yet", no demo provider', async () => {
    const { findByText, queryByText } = await render(withQueryClient(<Ai />));
    expect(await findByText('Nothing yet')).toBeTruthy();
    expect(queryByText('DeepSeek · deepseek-chat')).toBeNull();
  });

  test('the stored ai.default shows as provider · model; a hidden ai.<task> override does not', async () => {
    await mockDb.insert(settings).values([
      { key: 'ai.default', value: JSON.stringify({ providerId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-flash' }), updatedAt: 'x' },
      { key: 'ai.chat', value: JSON.stringify({ providerId: 'openai', model: 'gpt-4o-mini' }), updatedAt: 'x' },
    ]);
    const { findByText, queryByText } = await render(withQueryClient(<Ai />));
    expect(await findByText('Google Gemini · gemini-2.5-flash')).toBeTruthy();
    expect(queryByText('OpenAI (GPT) · gpt-4o-mini')).toBeNull();
  });
});

// Closeout B / Phase 1 Task 10: the Backup screen on a real (non-demo) database.
describe('Backup outside demo', () => {
  beforeEach(() => {
    jest.useRealTimers();
    mockDb = makeTestDb().db;
    useSession.setState({ demo: false });
    mockBackupList.mockReturnValue(undefined);
    Object.values(mockActions).forEach((f) => f.mockClear());
    mockActions.backupNow.mockResolvedValue({ made: { bytes: 4_200_000 } });
    mockActions.pickRestoreFile.mockResolvedValue(null);
  });

  test('nothing set up: "Nothing yet" everywhere, receipts off, no demo history; Back up now asks for a folder first', async () => {
    const { findByText, getAllByText, queryByText, getByText, getByLabelText } = await render(withQueryClient(<Backup />));
    expect(await findByText('Folder')).toBeTruthy();
    expect(getAllByText('Nothing yet')).toHaveLength(3); // folder, passphrase, history
    expect(getByLabelText('Include receipts').props.accessibilityState.checked).toBe(false);
    for (const demoValue of ['Downloads/Kompas', 'set', 'today 14:02', '4.2 MB']) expect(queryByText(demoValue)).toBeNull();
    await fireEvent.press(getByText('Back up now'));
    expect(useOverlay.getState().toast?.text).toBe('Choose a folder first');
    expect(mockActions.backupNow).not.toHaveBeenCalled();
  });

  test('the folder row opens the folder picker and the passphrase row the Passphrase sheet', async () => {
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await fireEvent.press(await findByText('Folder'));
    expect(mockActions.chooseFolder).toHaveBeenCalled();
    await fireEvent.press(getByText('Passphrase'));
    expect(useOverlay.getState().sheet).toEqual({ id: 'passphrase', props: { mode: 'set' }, instant: undefined });
  });

  test('stored backup settings show through, and the receipts switch is saved', async () => {
    await mockDb.insert(settings).values([
      { key: 'backup.folderUri', value: JSON.stringify('content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FKompas'), updatedAt: 'x' },
      { key: 'backup.passphraseSet', value: 'true', updatedAt: 'x' },
      { key: 'backup.lastAt', value: JSON.stringify('2025-03-01T08:15:00.000Z'), updatedAt: 'x' },
      { key: 'backup.lastBytes', value: '4200000', updatedAt: 'x' },
    ]);
    const { findByText, getByText, getByLabelText } = await render(withQueryClient(<Backup />));
    expect(await findByText('Kompas')).toBeTruthy();
    expect(getByText('set')).toBeTruthy();
    expect(getByText('1 Mar 09:15')).toBeTruthy();
    expect(getByText('4.2 MB')).toBeTruthy();
    await fireEvent.press(getByLabelText('Include receipts'));
    await waitFor(async () => expect(await getSetting<boolean>(mockDb, 'backup.includeImages')).toBe(true));
  });

  test('the history is the folder\'s own backups', async () => {
    await mockDb.insert(settings).values([{ key: 'backup.folderUri', value: JSON.stringify('content://x/tree/primary%3AKompas'), updatedAt: 'x' }]);
    mockBackupList.mockReturnValue([{ name: 'kompas-backup-20250301-0915.enc', uri: 'u', bytes: 3_900_000, createdAt: '2025-03-01T08:15:00.000Z' }]);
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    expect(await findByText('1 Mar 09:15')).toBeTruthy();
    expect(getByText('3.9 MB')).toBeTruthy();
  });

  test('Back up now with a remembered passphrase backs up (with the receipts choice) and toasts the size', async () => {
    await mockDb.insert(settings).values([{ key: 'backup.folderUri', value: JSON.stringify('content://x/tree/primary%3AKompas'), updatedAt: 'x' }]);
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await findByText('Kompas');
    await act(async () => { fireEvent.press(getByText('Back up now')); });
    expect(mockActions.backupNow).toHaveBeenCalledWith(false);
    await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Backup made, 4.2 MB'));
  });

  test('Back up now without a remembered passphrase asks for it in the Passphrase sheet', async () => {
    await mockDb.insert(settings).values([{ key: 'backup.folderUri', value: JSON.stringify('content://x/tree/primary%3AKompas'), updatedAt: 'x' }]);
    mockActions.backupNow.mockResolvedValue({ needsPassphrase: true });
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await findByText('Kompas');
    await act(async () => { fireEvent.press(getByText('Back up now')); });
    await waitFor(() => expect(useOverlay.getState().sheet).toEqual({ id: 'passphrase', props: { mode: 'backup', includeImages: false }, instant: undefined }));
  });

  test('a failed backup says so', async () => {
    await mockDb.insert(settings).values([{ key: 'backup.folderUri', value: JSON.stringify('content://x/tree/primary%3AKompas'), updatedAt: 'x' }]);
    mockActions.backupNow.mockRejectedValue(new Error('disk full'));
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await findByText('Kompas');
    await act(async () => { fireEvent.press(getByText('Back up now')); });
    await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Backup failed. Try again.'));
  });

  test('Restore (no folder needed): pick the file → confirm with its date → its passphrase', async () => {
    mockActions.pickRestoreFile.mockResolvedValue({ uri: 'content://dl/kompas-backup-20250301-0915.enc', createdAt: '2025-03-01T08:15:00.000Z' });
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await findByText('Folder');
    await act(async () => { fireEvent.press(getByText('Restore')); });
    await waitFor(() => expect(useOverlay.getState().dialog?.id).toBe('restore'));
    expect((useOverlay.getState().dialog?.props as { body: string }).body).toBe('This replaces all data on this phone with the backup from 1 Mar 09:15.');
    const confirm = (useOverlay.getState().dialog?.props as { actions: { onPress: () => void }[] }).actions[1];
    await act(() => confirm.onPress());
    expect(useOverlay.getState().sheet).toEqual({ id: 'passphrase', props: { mode: 'restore', fileUri: 'content://dl/kompas-backup-20250301-0915.enc' }, instant: undefined });
  });

  test('Restore in a household says what goes with it: a backup never holds the household', async () => {
    await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: 'me', now: new Date('2026-10-04T10:00:00.000Z') });
    mockActions.pickRestoreFile.mockResolvedValue({ uri: 'content://dl/kompas-backup-20250301-0915.enc', createdAt: '2025-03-01T08:15:00.000Z' });
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await findByText('Folder');
    await act(async () => { fireEvent.press(getByText('Restore')); });
    await waitFor(() => expect(useOverlay.getState().dialog?.id).toBe('restore'));
    expect(useOverlay.getState().dialog?.props).toMatchObject({
      body: 'This replaces all data on this phone with the backup from 1 Mar 09:15.',
      more: 'Your household is not in a backup. What you owe each other is then no longer on this phone, only on the other phones.',
    });
  });

  test('Restore with the picker closed does nothing', async () => {
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await findByText('Folder');
    await act(async () => { fireEvent.press(getByText('Restore')); });
    expect(mockActions.pickRestoreFile).toHaveBeenCalled();
    expect(useOverlay.getState().dialog).toBeNull();
    expect(useOverlay.getState().toast).toBeNull();
  });
});
