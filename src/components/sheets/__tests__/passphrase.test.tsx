import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { Passphrase } from '../Passphrase';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { BackupError } from '@/integrations/backup/crypto';

// The backup service has its own tests (src/integrations/backup); here only the sheet's validation and wiring.
const mockSetPassphrase = jest.fn(async (..._a: unknown[]) => undefined);
const mockExport = jest.fn(async (..._a: unknown[]) => ({ uri: 'u', name: 'n', bytes: 4_200_000 }));
const mockRestore = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@/integrations/backup/BackupService', () => ({
  setPassphrase: (...a: unknown[]) => mockSetPassphrase(...a),
  exportBackup: (...a: unknown[]) => mockExport(...a),
  restoreBackup: (...a: unknown[]) => mockRestore(...a),
}));
const mockDb = { tag: 'db' };
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

function renderSheet(props: Record<string, unknown>) {
  return render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><Passphrase {...props} /></Sheet>)));
}
beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'passphrase' }, toast: null });
  mockSetPassphrase.mockClear(); mockExport.mockClear(); mockRestore.mockReset();
});
afterEach(() => jest.useRealTimers());

type R = Awaited<ReturnType<typeof renderSheet>>;
const type = async (r: R, id: string, v: string) => { await fireEvent.changeText(r.getByTestId(`${id}-input`), v); };

test('set mode refuses a passphrase under 12 characters', async () => {
  const r = await renderSheet({ mode: 'set' });
  await type(r, 'passphrase-1', 'short'); await type(r, 'passphrase-2', 'short');
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(r.getByText('At least 12 characters.')).toBeTruthy();
  expect(mockSetPassphrase).not.toHaveBeenCalled();
});

test('set mode refuses two different passphrases', async () => {
  const r = await renderSheet({ mode: 'set' });
  await type(r, 'passphrase-1', 'correct horse'); await type(r, 'passphrase-2', 'correct hose');
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(r.getByText('The passphrases differ.')).toBeTruthy();
  expect(mockSetPassphrase).not.toHaveBeenCalled();
});

test('set mode stores the passphrase (remembered by default), closes and toasts', async () => {
  const r = await renderSheet({ mode: 'set' });
  expect(r.getByText('Without the passphrase a backup cannot be opened. Kompas cannot recover it for you.')).toBeTruthy();
  await type(r, 'passphrase-1', 'correct horse'); await type(r, 'passphrase-2', 'correct horse');
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(mockSetPassphrase).toHaveBeenCalledWith(mockDb, 'correct horse', true);
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Saved');
});

test('backup mode stores the choice, then backs up with the typed passphrase and toasts the size', async () => {
  const r = await renderSheet({ mode: 'backup', includeImages: true });
  await fireEvent.press(r.getByText('Remember on this phone'));
  await type(r, 'passphrase-1', 'correct horse'); await type(r, 'passphrase-2', 'correct horse');
  await act(async () => { fireEvent.press(r.getByText('Back up now')); });
  expect(mockSetPassphrase).toHaveBeenCalledWith(mockDb, 'correct horse', false);
  expect(mockExport).toHaveBeenCalledWith(mockDb, { includeImages: true, passphrase: 'correct horse' });
  expect(useOverlay.getState().toast?.text).toBe('Backup made, 4.2 MB');
});

test('restore mode asks once and shows a wrong passphrase inline, keeping the sheet open', async () => {
  mockRestore.mockRejectedValueOnce(new BackupError('wrong-passphrase'));
  const r = await renderSheet({ mode: 'restore', fileUri: 'content://b.enc' });
  expect(r.getByText('Enter the passphrase of this backup.')).toBeTruthy();
  expect(r.queryByTestId('passphrase-2-input')).toBeNull();
  await type(r, 'passphrase-1', 'nope nope');
  await act(async () => { fireEvent.press(r.getByText('Restore')); });
  expect(mockRestore).toHaveBeenCalledWith(mockDb, 'content://b.enc', 'nope nope');
  await waitFor(() => expect(r.getByText('Wrong passphrase.')).toBeTruthy());
  expect(useOverlay.getState().sheet).not.toBeNull();
});

test('restore mode says so when the file is not a backup', async () => {
  mockRestore.mockRejectedValueOnce(new BackupError('corrupt'));
  const r = await renderSheet({ mode: 'restore', fileUri: 'content://x.txt' });
  await type(r, 'passphrase-1', 'whatever1');
  await act(async () => { fireEvent.press(r.getByText('Restore')); });
  await waitFor(() => expect(r.getByText('This file is not a Kompas backup.')).toBeTruthy());
});

// S10 (UI half): twelve characters at least, and a hint to go longer while the phrase is short of strong.
test('set mode refuses 11 characters, accepts 12, and hints at a longer phrase until 16', async () => {
  const r = await renderSheet({ mode: 'set' });
  await type(r, 'passphrase-1', 'elevenchars'); await type(r, 'passphrase-2', 'elevenchars');
  expect(r.getByText('Longer is stronger: try a phrase of several words.')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(r.getByText('At least 12 characters.')).toBeTruthy();
  expect(mockSetPassphrase).not.toHaveBeenCalled();
  await type(r, 'passphrase-1', 'twelve chars'); await type(r, 'passphrase-2', 'twelve chars');
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(mockSetPassphrase).toHaveBeenCalledWith(mockDb, 'twelve chars', true);
});

test('a long phrase shows no hint', async () => {
  const r = await renderSheet({ mode: 'set' });
  await type(r, 'passphrase-1', 'a phrase of several words');
  expect(r.queryByText('Longer is stronger: try a phrase of several words.')).toBeNull();
});
