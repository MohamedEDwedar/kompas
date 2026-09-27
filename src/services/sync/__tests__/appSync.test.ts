import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';
import { syncRuns } from '@/data/schema';

const mockDb = makeTestDb().db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/bank/credentials', () => ({ bankClientFromStore: async () => null }));
jest.mock('@/services/backup/BackupService', () => ({ maybeBackup: async () => 'skipped' }));
// Phase 6a: the reschedule step runs against a device without notification permission.
jest.mock('@/platform/notifications', () => ({ notifications: { ensurePermission: async () => false, permissionState: async () => 'denied', ensureChannels: async () => {}, cancelAllKompas: async () => {}, schedule: async () => 'x', list: async () => [], onTap: () => () => {} } }));
// Deferred item 3: after the sync, the closed period's narration goes into its inbox message.
const mockNarrate = jest.fn(async () => false);
jest.mock('@/integrations/llm/narration', () => ({ narrateClosedCycle: (...a: unknown[]) => mockNarrate(...(a as [])) }));
import { useSession } from '@/state/session';
import { runAppSync, setSyncInvalidate, useSyncState } from '../appSync';

test('a run without a bank: rollover, post-processing, alerts, backup; the screens refresh; state goes back to idle', async () => {
  const invalidate = jest.fn();
  setSyncInvalidate(invalidate);
  const p = runAppSync('open');
  expect(useSyncState.getState().running).toBe(true);
  const s = await p;
  expect(s.steps.map((x) => x.name)).toEqual(['rollover', 'bank', 'receipts', 'mail', 'postProcess', 'alerts', 'reschedule', 'backup']);
  expect(s.steps.find((x) => x.name === 'reschedule')?.status).toBe('ok');
  expect(s.steps.every((x) => x.status !== 'error')).toBe(true);
  expect(invalidate).toHaveBeenCalled();
  expect(useSyncState.getState()).toMatchObject({ running: false, last: s });
  expect(await getSetting(mockDb, 'lastSyncAt')).toBe(s.finishedAt);
  expect((await mockDb.select().from(syncRuns)).map((r) => r.job)).toEqual(['sync']);
});

test('after the sync, the period-close message is narrated in the app\'s language; the screens refresh when it changed', async () => {
  const invalidate = jest.fn();
  setSyncInvalidate(invalidate);
  useSession.setState({ lang: 'ar' });
  mockNarrate.mockClear();
  let done!: () => void;
  const narrated = new Promise<void>((r) => { done = r; });
  mockNarrate.mockImplementationOnce(async () => { done(); return true; });
  await runAppSync('manual');
  await narrated;
  await new Promise((r) => setImmediate(r));
  expect(mockNarrate).toHaveBeenCalledWith(mockDb, 'ar', expect.any(Date));
  expect(invalidate).toHaveBeenCalledTimes(2);
});
