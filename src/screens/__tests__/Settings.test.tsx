import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Ai } from '../settings/Ai';
import { Import } from '../settings/Import';
import { Backup } from '../settings/Backup';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { settings } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

// Ai/Import/Backup are all fixture-backed (useSettingsDemo.ts reads src/data/demo/fixture.ts directly,
// no db) — same reasoning as src/screens/__tests__/Chat.test.tsx, no data-hook mocks needed.
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));
// The real import (document picker + service) is mocked; the service has its own test.
const mockImport = jest.fn();
jest.mock('@/hooks/useImport', () => ({ useImport: () => mockImport() }));

beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  mockBack.mockClear();
  mockImport.mockReturnValue({ progress: null, pick: jest.fn() });
  useSession.setState({ lang: 'en', demo: true, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterEach(() => jest.useRealTimers());

describe('Ai', () => {
  test('renders the privacy paragraph, all five task rows and the masked key field', async () => {
    const { getByTestId, getByText } = await render(withQueryClient(<Ai />));
    expect(getByTestId('screen-settings-ai')).toBeTruthy();
    expect(getByText('AI')).toBeTruthy();
    expect(getByText(/Kompas only sends shop names/)).toBeTruthy();
    expect(getByText('Categorise')).toBeTruthy();
    expect(getByText('DeepSeek · deepseek-chat')).toBeTruthy();
    expect(getByText('Read receipts')).toBeTruthy();
    expect(getByText('OpenRouter · gemini-flash')).toBeTruthy();
    expect(getByText('Classify items')).toBeTruthy();
    expect(getByText('Explanations')).toBeTruthy();
    expect(getByText('Chat')).toBeTruthy();
    expect(getByText('Ollama (LAN)')).toBeTruthy();
    expect(getByText('sk-••••••••••••••••4f2a')).toBeTruthy();
  });

  test('only the first (Categorise) row opens ProviderPicker; the others have no handler', async () => {
    const { getByText } = await render(withQueryClient(<Ai />));
    await fireEvent.press(getByText('Categorise'));
    expect(useOverlay.getState().sheet).toEqual({ id: 'provider', props: { task: 'categorise' } });
    await act(async () => { useOverlay.setState({ sheet: null }); });
    await fireEvent.press(getByText('Read receipts'));
    expect(useOverlay.getState().sheet).toBeNull();
  });

  test('Test opens the AiTest sheet', async () => {
    const { getByText } = await render(withQueryClient(<Ai />));
    await fireEvent.press(getByText('Test'));
    expect(useOverlay.getState().sheet?.id).toBe('ai-test');
  });

  test('back returns to the hub', async () => {
    const { getByText } = await render(withQueryClient(<Ai />));
    await fireEvent.press(getByText('Settings'));
    expect(mockBack).toHaveBeenCalled();
  });
});

describe('Import', () => {
  test('idle: choose-file button, no result yet', async () => {
    const { getByTestId, getByText, queryByText } = await render(withQueryClient(<Import />));
    expect(getByTestId('screen-settings-import')).toBeTruthy();
    expect(getByText('Choose CAMT file')).toBeTruthy();
    expect(queryByText('Reading file…')).toBeNull();
  });

  test('runs the demo import sequence in order on fake timers, then navigates to Today', async () => {
    const { getByText, queryByText } = await render(withQueryClient(<Import />));
    await fireEvent.press(getByText('Choose CAMT file'));
    expect(getByText('Reading file…')).toBeTruthy();

    await act(async () => { jest.advanceTimersByTime(700); });
    expect(getByText('1.842 new, 0 duplicates, 2 accounts')).toBeTruthy();
    expect(getByText('Assigning categories…')).toBeTruthy();
    expect(queryByText('Reading file…')).toBeNull();

    await act(async () => { jest.advanceTimersByTime(700); });
    expect(getByText('Categories assigned · 14 fixed costs found')).toBeTruthy();
    expect(queryByText('Assigning categories…')).toBeNull();
    const toToday = getByText('To Today');
    await fireEvent.press(toToday);
    expect(mockPush).toHaveBeenCalledWith('/');
  });

  // Phase 1 Task 8: outside demo the button runs the real import (useImport, its own service test) and the
  // screen shows its three stages with the real counts; errors say what went wrong.
  test('outside demo the button picks files and the screen follows the real import', async () => {
    useSession.setState({ demo: false });
    const pick = jest.fn(async () => undefined);
    mockImport.mockReturnValue({ progress: null, pick });
    const view = await render(withQueryClient(<Import />));
    await fireEvent.press(view.getByText('Choose CAMT file'));
    expect(pick).toHaveBeenCalled();

    mockImport.mockReturnValue({ progress: { stage: 'reading' }, pick });
    await view.rerender(withQueryClient(<Import />));
    expect(view.getByText('Reading file…')).toBeTruthy();

    mockImport.mockReturnValue({ progress: { stage: 'categorising', newCount: 1842, dupCount: 0, accounts: 2 }, pick });
    await view.rerender(withQueryClient(<Import />));
    expect(view.getByText('1.842 new, 0 duplicates, 2 accounts')).toBeTruthy();
    expect(view.getByText('Assigning categories…')).toBeTruthy();

    mockImport.mockReturnValue({ progress: { stage: 'done', newCount: 31, dupCount: 0, accounts: 1, fixedFound: 0, skippedLlm: null }, pick });
    await view.rerender(withQueryClient(<Import />));
    expect(view.getByText('31 new, 0 duplicates, 1 account')).toBeTruthy();
    expect(view.getByText('Categories assigned')).toBeTruthy();
    await fireEvent.press(view.getByText('To Today'));
    expect(mockPush).toHaveBeenCalledWith('/');
  });

  test('outside demo a file that is not CAMT.053 says so', async () => {
    useSession.setState({ demo: false });
    mockImport.mockReturnValue({ progress: { stage: 'error', code: 'not-camt053' }, pick: jest.fn() });
    const { getByText } = await render(withQueryClient(<Import />));
    expect(getByText('This file is not a CAMT.053 statement.')).toBeTruthy();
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
    expect(getByText('4,2 MB')).toBeTruthy();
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
    expect(useOverlay.getState().toast?.text).toBe('Backup made, 4,2 MB');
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

  test('nothing configured: every task and the key read "Nothing yet", no demo providers or key', async () => {
    const { getAllByText, queryByText, getByText } = await render(withQueryClient(<Ai />));
    await waitFor(() => expect(getAllByText('Nothing yet')).toHaveLength(6)); // five tasks and the key field
    expect(getByText('DeepSeek API key')).toBeTruthy(); // the default preset (owner decision #5)
    for (const demoValue of ['DeepSeek · deepseek-chat', 'OpenRouter · gemini-flash', 'Ollama (LAN)', 'sk-••••••••••••••••4f2a']) expect(queryByText(demoValue)).toBeNull();
  });

  test('stored task configs show provider and model; vision is not filled from ai.default', async () => {
    await mockDb.insert(settings).values([
      { key: 'ai.default', value: JSON.stringify({ providerId: 'gemini', model: 'gemini-2.5-flash' }), updatedAt: 'x' },
      { key: 'ai.chat', value: JSON.stringify({ providerId: 'openai', model: 'gpt-4o-mini' }), updatedAt: 'x' },
    ]);
    const { findAllByText, getByText, getAllByText } = await render(withQueryClient(<Ai />));
    expect(await findAllByText('Google Gemini · gemini-2.5-flash')).toHaveLength(3); // categorise, items, explain
    expect(getByText('OpenAI (GPT) · gpt-4o-mini')).toBeTruthy();
    expect(getAllByText('Nothing yet')).toHaveLength(2); // read receipts, and the key field
    expect(getByText('API key (Google Gemini)')).toBeTruthy();
  });
});

// Closeout B: the Backup screen on a real (non-demo) database.
describe('Backup outside demo', () => {
  beforeEach(() => { jest.useRealTimers(); mockDb = makeTestDb().db; useSession.setState({ demo: false }); });

  test('nothing set up: "Nothing yet" everywhere, receipts off, no demo history; the actions say to choose a folder', async () => {
    const { findByText, getAllByText, queryByText, getByText, getByLabelText } = await render(withQueryClient(<Backup />));
    expect(await findByText('Folder')).toBeTruthy();
    expect(getAllByText('Nothing yet')).toHaveLength(3); // folder, passphrase, history
    expect(getByLabelText('Include receipts').props.accessibilityState.checked).toBe(false);
    for (const demoValue of ['Downloads/Kompas', 'set', 'today 14:02', '4,2 MB']) expect(queryByText(demoValue)).toBeNull();
    await fireEvent.press(getByText('Back up now'));
    expect(useOverlay.getState().toast?.text).toBe('Choose a folder first');
    await act(() => useOverlay.setState({ toast: null }));
    await fireEvent.press(getByText('Restore'));
    expect(useOverlay.getState().dialog).toBeNull();
    expect(useOverlay.getState().toast?.text).toBe('Choose a folder first');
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
    expect(getByText('4,2 MB')).toBeTruthy();
    await fireEvent.press(getByLabelText('Include receipts'));
    await waitFor(async () => expect(await getSetting<boolean>(mockDb, 'backup.includeImages')).toBe(true));
    await fireEvent.press(getByText('Restore'));
    expect((useOverlay.getState().dialog?.props as { body: string }).body).toBe('This replaces all data on this phone with the backup from 1 Mar 09:15.');
  });

  // Review M1: with a folder chosen, the run and the restore (Phase 1 Task 10) say so instead of doing nothing.
  test('with a folder but no backup yet: Back up now and Restore say "Not available yet"; the restore dialog too', async () => {
    await mockDb.insert(settings).values([{ key: 'backup.folderUri', value: JSON.stringify('content://x/tree/primary%3AKompas'), updatedAt: 'x' }]);
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await findByText('Kompas');
    await fireEvent.press(getByText('Back up now'));
    expect(useOverlay.getState().toast?.text).toBe('Not available yet');
    await act(() => useOverlay.setState({ toast: null }));
    await fireEvent.press(getByText('Restore'));
    expect(useOverlay.getState().dialog).toBeNull();
    expect(useOverlay.getState().toast?.text).toBe('Not available yet');
  });

  test('the restore dialog confirm outside demo says "Not available yet", not "Restored"', async () => {
    await mockDb.insert(settings).values([
      { key: 'backup.folderUri', value: JSON.stringify('content://x/tree/primary%3AKompas'), updatedAt: 'x' },
      { key: 'backup.lastAt', value: JSON.stringify('2025-03-01T08:15:00.000Z'), updatedAt: 'x' },
    ]);
    const { findByText, getByText } = await render(withQueryClient(<Backup />));
    await findByText('Kompas');
    await fireEvent.press(getByText('Restore'));
    const confirm = (useOverlay.getState().dialog?.props as { actions: { onPress: () => void }[] }).actions[1];
    await act(() => confirm.onPress());
    expect(useOverlay.getState().toast?.text).toBe('Not available yet');
  });
});
