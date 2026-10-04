import { makeTestDb } from '@/data/__tests__/testDb';
import { createMemory } from '@/integrations/secrets/providers/memory';
import { makeBackupService } from '../BackupService';
import { createMemoryBackupStore } from '../providers/memory';

jest.setTimeout(30_000);
const fakeDb = () => makeTestDb().db;

test('export writes one named file, prunes to config.keep, remembers the passphrase only when asked', async () => {
  const store = createMemoryBackupStore();
  const secrets = createMemory();
  const reload = jest.fn(async () => {});
  const svc = makeBackupService({
    store, secrets, reload, config: { keep: 2 },
    db: { serialize: async () => new Uint8Array([1]), scrub: async (b) => b, replace: async () => {} },
    photos: { readAll: async () => [], writeAll: async () => {} },
  });
  const db = fakeDb();
  const dest = await svc.pickFolder(db);
  for (const d of ['2026-10-01T09:00:00Z', '2026-10-02T09:00:00Z', '2026-10-03T09:00:00Z']) await svc.exportBackup(db, { includeImages: false, passphrase: 'pw', now: new Date(d) });
  expect((await store.list(dest!)).map((f) => f.name).sort()).toEqual(['kompas-backup-20261002-1100.enc', 'kompas-backup-20261003-1100.enc']);
  expect(await secrets.get('backup.passphrase')).toBeNull();
  await svc.setPassphrase(db, 'pw', true);
  expect(await svc.hasRememberedPassphrase()).toBe(true);
  await svc.setPassphrase(db, 'pw', false);
  expect(await svc.hasRememberedPassphrase()).toBe(false);
});

test('a backup store that is not available says so with a typed error', async () => {
  const { unavailableBackupStore } = require('../providers/folder/index.web');
  await expect(unavailableBackupStore.write('d', 'n', new Uint8Array())).rejects.toMatchObject({ name: 'BackupStoreError', kind: 'unavailable' });
});
