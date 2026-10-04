import Database from 'better-sqlite3';
import { makeTestDb } from '@/data/__tests__/testDb';
import { createHouseholdRow, getHousehold } from '@/sharing/repo';
import { exportBackup, restoreBackup, setPassphrase } from '../BackupService';
import { setSetting } from '@/data/repos/settings';
import type { BackupPlatform } from '../platform';

const mockFolder = new Map<string, Uint8Array>();
const mockSecrets = new Map<string, string>();
let live: Database.Database;
let bytes: Uint8Array;
const mockPlatform: BackupPlatform = {
  serializeDb: async () => bytes,
  scrubDb: async (b) => b,
  // The live connection ends up holding the backup's rows, household included.
  replaceDb: async (b) => {
    const src = new Database(Buffer.from(b));
    live.exec('DELETE FROM share_household');
    for (const r of src.prepare('SELECT * FROM share_household').all() as Record<string, unknown>[])
      live.prepare('INSERT INTO share_household (id, name, my_member_id, key_gen, created_at) VALUES (@id, @name, @my_member_id, @key_gen, @created_at)').run(r);
  },
  pickFolder: async () => 'content://x',
  listFolder: () => [],
  writeFile: (_f, name, b) => { mockFolder.set(name, b); return `mem://${name}`; },
  readFile: async (uri) => mockFolder.get(uri.replace('mem://', ''))!,
  deleteFile: () => undefined,
  readReceipts: async () => [],
  writeReceipts: () => undefined,
  getSecret: async (k) => mockSecrets.get(k) ?? null,
  setSecret: async (k, v) => { if (v) mockSecrets.set(k, v); else mockSecrets.delete(k); },
  reload: async () => undefined,
};
jest.mock('../platform', () => ({ get platform() { return mockPlatform; } }));
jest.mock('@/integrations/secrets/secureStore', () => ({ deleteSecret: async (k: string) => { mockSecrets.delete(k); } }));
jest.setTimeout(30_000);

test('restore leaves no household and deletes the keys, even for a backup that holds one', async () => {
  const { raw, db } = makeTestDb();
  live = raw;
  await setSetting(db, 'backup.folderUri', 'content://x');
  await setPassphrase(db, 'pw', true);
  await createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: new Date(), keyGen: 2 });
  mockSecrets.set('share.key.1', 'k1'); mockSecrets.set('share.key.2', 'k2'); mockSecrets.set('share.member.private', 'p');
  bytes = new Uint8Array(raw.serialize());
  const r = await exportBackup(db, { includeImages: false, now: new Date() });
  await restoreBackup(db, r.uri, 'pw');
  expect(await getHousehold(db)).toBeNull();
  expect([...mockSecrets.keys()].filter((k) => k.startsWith('share.'))).toEqual([]);
});
