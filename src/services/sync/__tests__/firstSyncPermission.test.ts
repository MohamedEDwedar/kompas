import { makeTestDb } from '@/data/__tests__/testDb';
import { resetSyncThrottle, runAppSync } from '../appSync';

// Clarity C7, C-75: the first sync after a start plans the phone's notices again (C-61), but it must not be what asks Android for the permission: on a new phone
// nothing has been said yet. That question comes with the first notice, or when the owner pulls to refresh.
const mockDb = makeTestDb().db;
const mockPhone = {
  state: 'undetermined' as 'granted' | 'undetermined',
  ensurePermission: jest.fn(async (): Promise<boolean> => mockPhone.state === 'granted'), permissionState: async (): Promise<'granted' | 'undetermined'> => mockPhone.state, ensureChannels: async () => {}, cancelAllKompas: jest.fn(async () => {}),
  schedule: async () => 'x', list: async () => [], onTap: () => () => {},
};
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/bank/credentials', () => ({ aggregatorFromStore: async () => null }));
jest.mock('@/integrations/backup/BackupService', () => ({ maybeBackup: async () => 'skipped' }));
jest.mock('@/integrations/llm/narration', () => ({ narrateClosedCycle: async () => false }));
jest.mock('@/platform/registry', () => ({ ...jest.requireActual('@/platform/registry'), notifications: () => mockPhone }));

const sync = async (trigger: 'open' | 'manual') => {
  resetSyncThrottle();
  const s = await runAppSync(trigger);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); // the notices are planned beside the sync
  return s.changes!.alerts;
};

test('an empty app on a new phone: the first sync asks nothing, a pull to refresh does', async () => {
  expect(await sync('open')).toBe(0);
  expect(mockPhone.ensurePermission).not.toHaveBeenCalled();
  await sync('manual');
  expect(mockPhone.ensurePermission).toHaveBeenCalled();
});

test('with the permission given before, the first sync after a start plans again', async () => {
  mockPhone.state = 'granted';
  mockPhone.cancelAllKompas.mockClear();
  await jest.isolateModulesAsync(async () => {
    const app = require('../appSync') as typeof import('../appSync'); // the app starts
    await app.runAppSync('open');
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  });
  expect(mockPhone.cancelAllKompas).toHaveBeenCalled();
});
