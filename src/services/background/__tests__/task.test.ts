import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';

// Phase 9 Task 4 (phone spec §12.4, F30): an opt-in, best-effort background sync. Nothing relies on it.
const mockRegister = jest.fn(async (_n: string, _o: unknown) => undefined);
const mockUnregister = jest.fn(async (_n: string) => undefined);
let mockRegistered = false;
jest.mock('expo-background-task', () => ({
  registerTaskAsync: (n: string, o: unknown) => { mockRegistered = true; return mockRegister(n, o); },
  unregisterTaskAsync: (n: string) => { mockRegistered = false; return mockUnregister(n); },
  getStatusAsync: async () => 2,
  BackgroundTaskStatus: { Restricted: 1, Available: 2 },
  BackgroundTaskResult: { Success: 1, Failed: 2 },
}));
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: async () => mockRegistered,
}));
const BACKGROUND_SYNC_TASK = 'kompas-background-sync'; // the adapter's name (src/platform/providers/backgroundTasks.ts)
import { backgroundSyncStatus, planBackgroundRun, runBackgroundSync, setBackgroundSyncEnabled } from '../task';

const now = new Date('2026-09-13T12:00:00+02:00');

test('disabled → skip', () => {
  expect(planBackgroundRun({ enabled: false, lastSuccessAt: null, now })).toBe('skip');
});
test('a sync less than 3 h ago → skip; older, or never → run', () => {
  expect(planBackgroundRun({ enabled: true, lastSuccessAt: '2026-09-13T09:30:00.000Z', now })).toBe('skip'); // 30 min
  expect(planBackgroundRun({ enabled: true, lastSuccessAt: '2026-09-13T05:00:00.000Z', now })).toBe('run'); // 5 h
  expect(planBackgroundRun({ enabled: true, lastSuccessAt: null, now })).toBe('run');
});

test('switching on stores the choice and registers the task (every 3 h at the earliest); off unregisters', async () => {
  const { db } = makeTestDb();
  await setBackgroundSyncEnabled(db, true);
  expect(await getSetting(db, 'backgroundSync')).toBe(true);
  expect(mockRegister).toHaveBeenCalledWith(BACKGROUND_SYNC_TASK, { minimumInterval: 180 });
  expect(await backgroundSyncStatus()).toEqual({ registered: true, available: true });
  await setBackgroundSyncEnabled(db, false);
  expect(await getSetting(db, 'backgroundSync')).toBe(false);
  expect(mockUnregister).toHaveBeenCalledWith(BACKGROUND_SYNC_TASK);
  expect((await backgroundSyncStatus()).registered).toBe(false);
});

test('a run: skipped when off or recent, else syncs as "background" and notes the time; a failure is reported, not thrown', async () => {
  const { db } = makeTestDb();
  const sync = jest.fn(async (_t: string) => undefined);
  const deps = { db: async () => db, sync, now: () => now };
  expect(await runBackgroundSync(deps)).toBe('skipped');
  await setSetting(db, 'backgroundSync', true);
  await setSetting(db, 'lastSyncAt', '2026-09-13T09:30:00.000Z');
  expect(await runBackgroundSync(deps)).toBe('skipped');
  await setSetting(db, 'lastSyncAt', '2026-09-13T05:00:00.000Z');
  expect(await runBackgroundSync(deps)).toBe('ran');
  expect(sync).toHaveBeenCalledWith('background');
  expect(await getSetting(db, 'lastBackgroundRunAt')).toBe(now.toISOString());
  sync.mockRejectedValueOnce(new Error('offline'));
  await setSetting(db, 'lastSyncAt', '2026-09-13T05:00:00.000Z');
  expect(await runBackgroundSync(deps)).toBe('failed');
});

test('the task is defined at import, so the OS can start it without the app on screen', () => {
  expect(require('expo-task-manager').defineTask).toHaveBeenCalledWith(BACKGROUND_SYNC_TASK, expect.any(Function));
});

// Performance B: the task module is the first import of the app; the sync graph loads only when a run starts.
test('importing the task module does not load the sync', () => {
  jest.isolateModules(() => {
    let loaded = false;
    jest.doMock('@/services/sync/appSync', () => { loaded = true; return { runAppSync: jest.fn() }; });
    require('../task');
    expect(loaded).toBe(false);
  });
});
