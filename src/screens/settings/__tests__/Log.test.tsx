import { render, fireEvent } from '@testing-library/react-native';
import { Log } from '../Log';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { log, type LogEntry } from '@/lib/log';

// Phase 1 Task 11: outside demo the viewer reads the log files (src/lib/logStore.ts, mocked here).
const mockEntries = jest.fn(async (): Promise<LogEntry[]> => log.entries());
const mockExportLog = jest.fn(async () => true);
jest.mock('@/lib/logStore', () => ({ readLogEntries: () => mockEntries(), exportLog: () => mockExportLog(), installLogFile: () => {} }));

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test.
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useSession.setState({ lang: 'en', demo: true });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterEach(() => jest.useRealTimers());

test('"All" is the default filter: all nine demo lines render, one marked error', async () => {
  const { getByText, getAllByText, getByTestId } = await render(<Log />);
  expect(getByTestId('screen-settings-log')).toBeTruthy();
  expect(getAllByText(/^\d\d:\d\d:\d\d /)).toHaveLength(9); // every line starts with an HH:MM:SS timestamp
  expect(getByText(/bank\.sync abnamro ok inserted=3/)).toBeTruthy();
  const errorLine = getByText(/bank\.sync abnamro ERROR timeout after 30s/);
  expect(errorLine.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: expect.any(String) })]));
});

test('filter chips narrow the log lines (Errors: just the one error line; Bank: three bank lines)', async () => {
  const { getByText, queryByText } = await render(<Log />);
  await fireEvent.press(getByText('Errors'));
  expect(getByText(/ERROR timeout after 30s/)).toBeTruthy();
  expect(queryByText(/inserted=3 skipped=41/)).toBeNull();

  await fireEvent.press(getByText('Bank'));
  expect(getByText(/inserted=3 skipped=41/)).toBeTruthy();
  expect(queryByText(/receipts\.lidl/)).toBeNull();
});

test('back header reads "Diagnostics"; "Export log" shows a toast', async () => {
  const { getByText } = await render(<Log />);
  await fireEvent.press(getByText('Diagnostics'));
  expect(mockBack).toHaveBeenCalled();
  await fireEvent.press(getByText('Export log'));
  expect(useOverlay.getState().toast?.text).toBe('Log exported');
});

test('outside demo the viewer reads the real log (newest first), filters by level and scope, no demo lines', async () => {
  useSession.setState({ demo: false });
  log.info('bank.sync', 'abnamro ok inserted=2');
  log.error('ai.extract', 'timeout after 30s');
  const { getByText, queryByText, findByText } = await render(<Log />);
  expect(await findByText(/^\d\d:\d\d:\d\d ai\.extract timeout after 30s$/)).toBeTruthy();
  expect(getByText(/^\d\d:\d\d:\d\d bank\.sync abnamro ok inserted=2$/)).toBeTruthy();
  expect(queryByText(/receipts\.lidl/)).toBeNull();
  await fireEvent.press(getByText('Errors'));
  expect(queryByText(/bank\.sync/)).toBeNull();
  await fireEvent.press(getByText('Bank'));
  expect(getByText(/bank\.sync abnamro ok/)).toBeTruthy();
  expect(queryByText(/ai\.extract/)).toBeNull();
  await fireEvent.press(getByText('AI'));
  expect(getByText(/ai\.extract/)).toBeTruthy();
});

test('outside demo the viewer shows lines from the log file, earlier sessions included', async () => {
  useSession.setState({ demo: false });
  mockEntries.mockResolvedValueOnce([{ at: '2026-09-20T08:00:31.000Z', level: 'error', msg: 'backup.export failed {"error":"ENOSPC"}' }]);
  const { findByText } = await render(<Log />);
  expect(await findByText('10:00:31 backup.export failed {"error":"ENOSPC"}')).toBeTruthy();
});

test('outside demo Export log shares the file', async () => {
  useSession.setState({ demo: false });
  const { getByText } = await render(<Log />);
  await fireEvent.press(getByText('Export log'));
  expect(mockExportLog).toHaveBeenCalled();
});
