import { act, render, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Diagnostics } from '../Diagnostics';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls, settings, syncRuns } from '@/data/schema';
import { formatTime } from '@/lib/dates';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
// Phase 9: the background task's OS side; the setting itself goes to the test database.
let mockAvailable = true;
const mockSetEnabled = jest.fn(async (db: unknown, on: boolean) => { await require('@/data/repos/settings').setSetting(db, 'backgroundSync', on); });
jest.mock('@/services/background/task', () => ({ backgroundSyncStatus: async () => ({ registered: false, available: mockAvailable }), setBackgroundSyncEnabled: (db: unknown, on: boolean) => mockSetEnabled(db, on) }));
// Deferred item 5: the Android battery-optimisation shortcut (platform registry).
let mockBatteryAvailable = true;
const mockOpenBattery = jest.fn(async () => true);

const renderDiagnostics = () =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } })}><Diagnostics /></QueryClientProvider>);

// Phase 1 Task 11: the log file and the share sheet are the phone's (src/lib/logStore.ts); mocked here.
const mockExportLog = jest.fn(async () => true);
jest.mock('@/lib/logStore', () => ({ exportLog: () => mockExportLog(), readLogEntries: async () => [], installLogFile: () => {} }));

// Phase 3 Task 10: the cycle figures go to the clipboard (a hand check of safe-to-spend on real data).
const mockCopy = jest.fn(async (_t: string) => true);
jest.mock('expo-clipboard', () => ({ setStringAsync: (t: string) => mockCopy(t) }));

// Phase 6a Task 11: the OS side of local notifications (platform registry).
const mockList = jest.fn(async (): Promise<{ id: string; fireAt: Date | null; kind: string; title?: string }[]> => []);
const mockPermission = jest.fn(async () => 'granted' as const);
jest.mock('@/platform/registry', () => ({ ...jest.requireActual('@/platform/registry'), batteryShortcut: () => ({ available: () => mockBatteryAvailable, open: () => mockOpenBattery() }), notifications: () => ({ list: () => mockList(), permissionState: () => mockPermission() }) }));

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true, replace: mockReplace }) }));

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test (same
// reasoning as src/components/sheets/__tests__/sheets.test.tsx).
beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockDb = makeTestDb().db;
  useSession.setState({ lang: 'en', demo: true });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  await AsyncStorage.clear();
});
afterEach(() => jest.useRealTimers());

test('demo: four sync runs in prototype order, requests-today meta, ok/error chips', async () => {
  const { getByTestId, getByText, getAllByText } = await renderDiagnostics();
  expect(getByTestId('screen-settings-diagnostics')).toBeTruthy();
  expect(getByText('Bank requests today: 2 of 4')).toBeTruthy();
  // Rows in the prototype's own order: bank, Lidl Plus, Albert Heijn, bank (error).
  const names = getAllByText(/^(Bank|Lidl Plus|Albert Heijn)$/).map((n) => n.props.children);
  expect(names).toEqual(['Bank', 'Lidl Plus', 'Albert Heijn', 'Bank']);
  expect(getAllByText('ok')).toHaveLength(3);
  expect(getByText('error')).toBeTruthy();
});

test('"View log" navigates to the log route; "Export log" shows a toast', async () => {
  const { getByText } = await renderDiagnostics();
  await fireEvent.press(getByText('View log'));
  expect(mockPush).toHaveBeenCalledWith('/settings/diagnostics/log');
  await fireEvent.press(getByText('Export log'));
  expect(useOverlay.getState().toast?.text).toBe('Log exported');
});

test('back header reads "Settings" and calls router.back()', async () => {
  const { getByText } = await renderDiagnostics();
  await fireEvent.press(getByText('Settings'));
  expect(mockBack).toHaveBeenCalled();
});

// Native-only persisted demo switch (Task 8): visible under test (jest-expo's default platform is
// 'ios', not 'web'), toggling flips the session flag, persists to AsyncStorage and replaces to '/'.
test('demo switch toggles session.demo, persists kompas.demo, and replaces to /', async () => {
  useSession.setState({ demo: false });
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  const { getByLabelText } = await renderDiagnostics();
  const sw = getByLabelText('Demo data');
  await fireEvent.press(sw);
  expect(useSession.getState().demo).toBe(true);
  expect(mockReplace).toHaveBeenCalledWith('/');
  await Promise.resolve();
  expect(await AsyncStorage.getItem('kompas.demo')).toBe('1');
});

describe('outside demo (closeout #57): real sync_runs, no demo rows', () => {
  beforeEach(() => { jest.useRealTimers(); useSession.setState({ demo: false }); });

  test('an empty database shows the cap at 0 and "Nothing yet" instead of the demo runs', async () => {
    const { findByText, queryByText } = await renderDiagnostics();
    expect(await findByText('Bank requests today: 0 of 4')).toBeTruthy();
    expect(await findByText('Nothing yet')).toBeTruthy();
    expect(queryByText('Lidl Plus')).toBeNull();
  });

  test("stored runs render newest first with composed counts; only bank runs from today count", async () => {
    const now = new Date();
    const at = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();
    await mockDb.insert(syncRuns).values([
      { job: 'bank', startedAt: at(3 * 86_400_000), status: 'ok', inserted: 9, skipped: 0 },
      { job: 'camt', startedAt: at(60_000), finishedAt: at(50_000), status: 'ok', inserted: 1842, skipped: 0 },
      { job: 'bank', startedAt: at(1000), status: 'error', inserted: 0, skipped: 0, error: 'timeout after 30s' },
    ]);
    const { findByText, getAllByText, getByText } = await renderDiagnostics();
    expect(await findByText('Bank requests today: 1 of 4')).toBeTruthy();
    await waitFor(() => expect(getAllByText(/^(Bank|Import)$/).map((n) => n.props.children)).toEqual(['Bank', 'Import', 'Bank']));
    expect(getByText(`${formatTime(at(60_000), 'en')} · 1842 new, 0 duplicates`)).toBeTruthy();
    expect(getByText(`${formatTime(at(1000), 'en')} · timeout after 30s`)).toBeTruthy();
    expect(getByText('error')).toBeTruthy();
  });

  // Deferred items 2 and 4: the AI calls of this month per task, and how long the last full sync took.
  test('the AI calls per task and the last sync\'s duration', async () => {
    const now = new Date();
    const at = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();
    const call = (task: string) => ({ task, provider: 'deepseek', model: 'm', promptVersion: 'v', inputTokens: 10, outputTokens: 5, ms: 100, ok: 1, createdAt: at(60_000) });
    await mockDb.insert(llmCalls).values([call('categorise'), call('categorise'), call('chat'), call('mailExtract')]);
    await mockDb.insert(syncRuns).values([
      { job: 'sync', startedAt: at(90_000), finishedAt: at(87_200), status: 'ok', inserted: 0, skipped: 0 },
      { job: 'sync', startedAt: at(900_000), finishedAt: at(880_000), status: 'ok', inserted: 0, skipped: 0 },
    ]);
    const { findByText } = await renderDiagnostics();
    expect(await findByText('Per kind: Categorise 2 · Assistant 1 · E-mail 1')).toBeTruthy();
    expect(await findByText('Last sync: 2.8 s')).toBeTruthy();
  });

  test("Phase 5's shape: bank:<iban> rows count and read as Bank; sync summaries and throttled calls are left out", async () => {
    const now = new Date();
    const at = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();
    await mockDb.insert(syncRuns).values([
      { job: 'sync', startedAt: at(4000), status: 'ok', inserted: 0, skipped: 0 },
      { job: 'bank:NL91ABNA0417164300', startedAt: at(3000), status: 'ok', inserted: 4, skipped: 1 },
      { job: 'bank:NL91ABNA0417164300', startedAt: at(2000), status: 'throttled', inserted: 0, skipped: 0 },
    ]);
    const { findByText, getAllByText, queryByText } = await renderDiagnostics();
    expect(await findByText('Bank requests today: 1 of 4')).toBeTruthy();
    await waitFor(() => expect(getAllByText('Bank')).toHaveLength(1));
    expect(queryByText('sync')).toBeNull();
    expect(queryByText(/NL91/)).toBeNull();
  });

  test('the daily cap is per account: two accounts synced once each is 1 of 4, not 2', async () => {
    const now = new Date();
    const at = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();
    await mockDb.insert(syncRuns).values([
      { job: 'bank:NL91ABNA0417164300', startedAt: at(3000), status: 'ok', inserted: 4, skipped: 1 },
      { job: 'bank:NL00BUNQ0000009012', startedAt: at(3000), status: 'ok', inserted: 1, skipped: 0 },
    ]);
    const { findByText } = await renderDiagnostics();
    expect(await findByText('Bank requests today: 1 of 4')).toBeTruthy();
  });

  test('the AI calls this month (count and tokens) show under the bank line; last month does not count', async () => {
    const now = new Date();
    const row = (createdAt: string, inputTokens: number | null, outputTokens: number | null) => ({ task: 'categorise', provider: 'deepseek', model: 'deepseek-chat', promptVersion: 'categorise@v1', inputTokens, outputTokens, ms: 900, ok: 1, createdAt });
    await mockDb.insert(llmCalls).values([
      row(now.toISOString(), 1000, 200),
      row(new Date(now.getTime() - 60_000).toISOString(), 250, null),
      row(new Date(now.getTime() - 40 * 86_400_000).toISOString(), 9999, 9999),
    ]);
    const { findByText } = await renderDiagnostics();
    expect(await findByText('AI calls this month: 2 · 1,450 tokens')).toBeTruthy();
  });

  test('Export log shares the log file and says so; with no file yet it says there is nothing', async () => {
    const { findByText, getByText } = await renderDiagnostics();
    await fireEvent.press(await findByText('Export log'));
    await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Log exported'));
    mockExportLog.mockResolvedValueOnce(false);
    await fireEvent.press(getByText('Export log'));
    await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Nothing yet'));
  });

  test('Copy period figures puts this cycle\'s engine figures on the clipboard', async () => {
    await mockDb.insert(settings).values({ key: 'payday', value: '24', updatedAt: 'x' });
    const { findByText } = await renderDiagnostics();
    await fireEvent.press(await findByText('Copy period figures'));
    await waitFor(() => expect(mockCopy).toHaveBeenCalled());
    const json = JSON.parse(mockCopy.mock.calls[0][0]);
    expect(json).toEqual(expect.objectContaining({ cycle: expect.objectContaining({ start: expect.any(String) }), safeCents: 0, fixedDueCents: 0 }));
    expect(useOverlay.getState().toast?.text).toBe('Period figures copied');
  });

  test('Arabic composes the same counts through the prototype rules', async () => {
    useSession.setState({ lang: 'ar' });
    const { findByText } = await renderDiagnostics();
    expect(await findByText('طلبات البنك اليوم: ٠ من ٤')).toBeTruthy();
  });
});

test('the demo has no Copy period figures button (the prototype\'s data screen)', async () => {
  useSession.setState({ demo: true });
  const { queryByText } = await renderDiagnostics();
  expect(queryByText('Copy period figures')).toBeNull();
});

// Phase 6a Task 11: outside demo, the notification permission and the next scheduled notifications.
test('outside demo: permission, how many are scheduled and the next five by kind and time', async () => {
  useSession.setState({ demo: false });
  mockList.mockResolvedValueOnce([
    { id: 'c', fireAt: new Date('2027-01-30T08:00:00Z'), kind: 'contract_expiring' },
    { id: 'a', fireAt: new Date('2026-09-28T05:30:00Z'), kind: 'daily_allowance' },
    ...['b1', 'b2', 'b3', 'b4'].map((id, i) => ({ id, fireAt: new Date(`2026-10-0${i + 1}T05:30:00Z`), kind: 'daily_allowance' })),
  ]);
  const { findByText, getByText, getAllByText, queryByText } = await renderDiagnostics();
  expect(await findByText('Permission')).toBeTruthy();
  expect(getByText('allowed')).toBeTruthy();
  expect(getByText('Scheduled')).toBeTruthy();
  expect(getByText('6')).toBeTruthy();
  expect(getByText('28 Sep 07:30')).toBeTruthy(); // soonest first, Amsterdam time
  expect(getAllByText('daily_allowance')).toHaveLength(5);
  expect(queryByText('contract_expiring')).toBeNull(); // the sixth
});

test('Arabic: the count in its own digits, and a reminder by its own title', async () => {
  useSession.setState({ demo: false, lang: 'ar' });
  mockList.mockResolvedValueOnce([{ id: 'a', fireAt: new Date('2026-12-27T08:30:00Z'), kind: 'agenda_alert', title: 'Tandarts' }]);
  const { findByText, getAllByText, queryByText } = await renderDiagnostics();
  expect(await findByText('Tandarts')).toBeTruthy();
  expect(queryByText('agenda_alert')).toBeNull();
  expect(queryByText('1')).toBeNull();
  expect(getAllByText('١').length).toBeGreaterThan(0);
});

test('the demo shows no notification section (not on the prototype reference)', async () => {
  const { getByTestId, queryByText } = await renderDiagnostics();
  expect(getByTestId('screen-settings-diagnostics')).toBeTruthy();
  expect(queryByText('Permission')).toBeNull();
  expect(mockList).not.toHaveBeenCalled();
});

// Phase 9 Task 4 (F30): the opt-in background sync, real data only (hidden in the prototype's demo frame).
test('outside demo: "Update in the background" is off by default; switching it on registers it; the last run line', async () => {
  jest.useRealTimers();
  useSession.setState({ demo: false });
  await require('@/data/repos/settings').setSetting(mockDb, 'lastBackgroundRunAt', '2026-09-12T01:12:00.000Z');
  const { findByText, getByText, getByRole } = await renderDiagnostics();
  expect(await findByText('Update in the background')).toBeTruthy();
  expect(getByText('Tries to update every few hours; the app never relies on it.')).toBeTruthy();
  expect(getByText('Last background run: 12 Sep 03:12')).toBeTruthy();
  const sw = getByRole('switch', { name: 'Update in the background' });
  expect(sw.props.accessibilityState?.checked ?? sw.props['aria-checked']).toBe(false);
  await act(async () => { fireEvent.press(sw); });
  expect(mockSetEnabled).toHaveBeenCalledWith(mockDb, true);
});

// Deferred item 5: once the background update is on, Android gets the way to its battery-optimisation list.
test('outside demo, background update on, Android: the battery hint and the shortcut', async () => {
  jest.useRealTimers();
  useSession.setState({ demo: false });
  await require('@/data/repos/settings').setSetting(mockDb, 'backgroundSync', true);
  const { findByText, getByText } = await renderDiagnostics();
  expect(await findByText('Turn off battery optimisation')).toBeTruthy();
  expect(getByText('Android sometimes delays background work to save battery.')).toBeTruthy();
  await act(async () => { fireEvent.press(getByText('Turn off battery optimisation')); });
  expect(mockOpenBattery).toHaveBeenCalledTimes(1);
});

test('no battery shortcut while the background update is off, or off Android', async () => {
  jest.useRealTimers();
  useSession.setState({ demo: false });
  const off = await renderDiagnostics();
  expect(await off.findByText('Update in the background')).toBeTruthy();
  expect(off.queryByText('Turn off battery optimisation')).toBeNull();
  off.unmount();
  await require('@/data/repos/settings').setSetting(mockDb, 'backgroundSync', true);
  mockBatteryAvailable = false;
  const ios = await renderDiagnostics();
  expect(await ios.findByText('Update in the background')).toBeTruthy();
  expect(ios.queryByText('Turn off battery optimisation')).toBeNull();
  mockBatteryAvailable = true;
});

test('outside demo on a device without background tasks: says so, no switch', async () => {
  jest.useRealTimers();
  mockAvailable = false;
  useSession.setState({ demo: false });
  const { findByText, queryByText } = await renderDiagnostics();
  expect(await findByText('Not available on this device')).toBeTruthy();
  expect(queryByText('Update in the background')).toBeNull();
  mockAvailable = true;
});

test('the demo shows no background-sync row (hidden in the prototype frame)', async () => {
  const { queryByText } = await renderDiagnostics();
  expect(queryByText('Update in the background')).toBeNull();
});
