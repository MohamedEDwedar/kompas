import Database from 'better-sqlite3';
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { installLegacyPorts, type LegacyPlatform } from '@/test-utils/legacyBackupPorts';
import { exportBackup, restoreBackup, listBackups, pickFolder, setPassphrase, backupName, shouldBackup, prune, maybeBackup, BACKUP_SCRUB } from '../BackupService';
import { encrypt } from '../crypto';
import { pack } from '../archive';
import { sha256Hex } from '@/lib/hash';

// An in-memory folder, keystore and receipts directory stand in for SAF, SecureStore and the app's documents.
const mockFolder = new Map<string, { bytes: Uint8Array; modifiedAt: number }>();
const mockSecrets = new Map<string, string>();
const mockReceipts = new Map<string, Uint8Array>();
const mockDb: { bytes: Uint8Array | null; replaced: Uint8Array | null; live: Database.Database | null } = { bytes: null, replaced: null, live: null };
const mockReload = jest.fn();
let mockClock = 0;
const mockPlatform: LegacyPlatform = {
  serializeDb: async () => mockDb.bytes!,
  scrubDb: async (bytes, sql) => { const copy = new Database(Buffer.from(bytes)); copy.exec(sql.join(';\n')); const out = new Uint8Array(copy.serialize()); copy.close(); return out; },
  // Like the real online backup, the live connection ends up holding the backup's settings rows.
  replaceDb: async (b) => {
    mockDb.replaced = b;
    const src = new Database(Buffer.from(b));
    mockDb.live!.exec('DELETE FROM settings');
    for (const row of src.prepare('SELECT key, value, updated_at FROM settings').all() as { key: string; value: string; updated_at: string }[]) {
      mockDb.live!.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)').run(row.key, row.value, row.updated_at);
    }
  },
  pickFolder: async () => 'content://tree/primary%3ADownload%2FKompas',
  listFolder: () => [...mockFolder].map(([name, f]) => ({ name, uri: `mem://${name}`, bytes: f.bytes.length, modifiedAt: f.modifiedAt })),
  writeFile: (_folder, name, bytes) => { mockFolder.set(name, { bytes, modifiedAt: ++mockClock }); return `mem://${name}`; },
  readFile: async (uri) => mockFolder.get(uri.replace('mem://', ''))!.bytes,
  deleteFile: (uri) => { mockFolder.delete(uri.replace('mem://', '')); },
  readReceipts: async () => [...mockReceipts].map(([path, bytes]) => ({ path, bytes })),
  writeReceipts: (files) => { for (const f of files) mockReceipts.set(f.path, f.bytes); },
  getSecret: async (k) => mockSecrets.get(k) ?? null,
  setSecret: async (k, v) => { if (v) mockSecrets.set(k, v); else mockSecrets.delete(k); },
  reload: async () => { mockReload(); },
};
beforeAll(() => installLegacyPorts(mockPlatform));
// Every export and restore runs an async scrypt (Performance B): seconds each when the machine is loaded.
jest.setTimeout(30_000);
// These tests are about the service, not the KDF: a cheap scrypt keeps the file fast (crypto.test.ts runs the real one).
jest.mock('../crypto', () => {
  const actual = jest.requireActual('../crypto');
  return { ...actual, encrypt: (p: Uint8Array, pw: string, o = {}) => actual.encrypt(p, pw, { ...o, kdf: { N: 2 ** 10, r: 8, p: 1 } }) };
});

const NOW = new Date('2026-09-27T12:02:00.000Z'); // 14:02 in Amsterdam

async function ready() {
  const { raw, db } = makeTestDb();
  await setSetting(db, 'backup.folderUri', 'content://tree/primary%3ADownload%2FKompas');
  await setPassphrase(db, 'correct horse', true);
  mockDb.bytes = new Uint8Array(raw.serialize());
  mockDb.live = raw;
  return { raw, db };
}
beforeEach(() => { mockFolder.clear(); mockSecrets.clear(); mockReceipts.clear(); mockDb.bytes = null; mockDb.replaced = null; mockReload.mockReset(); });

test('the file name is kompas-backup-yyyyMMdd-HHmm.enc in Amsterdam time', () => {
  expect(backupName(NOW)).toBe('kompas-backup-20260927-1402.enc');
});

test('pickFolder stores the chosen folder', async () => {
  const { db } = makeTestDb();
  expect(await pickFolder(db)).toBe('content://tree/primary%3ADownload%2FKompas');
  expect(await getSetting(db, 'backup.folderUri')).toBe('content://tree/primary%3ADownload%2FKompas');
});

test('setPassphrase keeps it in the keystore only when remembered; the setting just says it is set', async () => {
  const { db } = makeTestDb();
  await setPassphrase(db, 'pw one', false);
  expect(mockSecrets.has('backup.passphrase')).toBe(false);
  expect(await getSetting(db, 'backup.passphraseSet')).toBe(true);
  await setPassphrase(db, 'pw two', true);
  expect(mockSecrets.get('backup.passphrase')).toBe('pw two');
  expect(await getSetting(db, 'backup.passphraseSet')).toBe(true);
});

test('export without a folder or without a passphrase fails with its own code', async () => {
  const { db } = makeTestDb();
  await expect(exportBackup(db, { includeImages: false, now: NOW })).rejects.toThrow('no-folder');
  await setSetting(db, 'backup.folderUri', 'content://x');
  await expect(exportBackup(db, { includeImages: false, now: NOW })).rejects.toThrow('no-passphrase');
});

test('export writes an encrypted file, records lastAt/lastBytes, and restore round-trips the database', async () => {
  const { raw, db } = await ready();
  raw.exec("INSERT INTO settings (key, value, updated_at) VALUES ('probe', '\"before\"', 'x')");
  mockDb.bytes = new Uint8Array(raw.serialize());
  const r = await exportBackup(db, { includeImages: false, now: NOW });
  expect(r.name).toBe('kompas-backup-20260927-1402.enc');
  expect(r.bytes).toBe(mockFolder.get(r.name)!.bytes.length);
  expect(new TextDecoder().decode(mockFolder.get(r.name)!.bytes.slice(0, 4))).toBe('KMP3');
  expect(await getSetting(db, 'backup.lastAt')).toBe(NOW.toISOString());
  expect(await getSetting(db, 'backup.lastBytes')).toBe(r.bytes);

  await restoreBackup(db, r.uri, 'correct horse');
  const restored = new Database(Buffer.from(mockDb.replaced!));
  expect(restored.prepare("SELECT value FROM settings WHERE key = 'probe'").get()).toEqual({ value: '"before"' });
  expect(mockReload).toHaveBeenCalledTimes(1);
});

// Phase 6c (phone spec §25.6): nothing from mail travels in a backup beyond purchases and senders.
test('a backup leaves out the seen mail messages and the mailboxes; purchases and senders travel, the live data stays', async () => {
  const { raw, db } = await ready();
  raw.exec(`INSERT INTO mail_accounts (provider, address, display, status, secret_ref, created_at) VALUES ('gmail_api', 'jan@gmail.com', 'j•••@gmail.com', 'connected', 'mail.token.1', 't');
    INSERT INTO mail_messages (mail_account_id, message_id, sender, subject, received_at) VALUES (1, 'm1', 'noreply@bol.com', 'Je bestelling', 't');
    INSERT INTO mail_senders (address_pattern, display_name, status, created_at) VALUES ('noreply@bol.com', 'bol.com', 'active', 't');
    INSERT INTO purchases (source, merchant, merchant_key, purchased_at, total_cents, currency, payment_method, status, created_at) VALUES ('mail', 'bol.com', 'name:BOL.COM', '2026-09-11', 10300, 'EUR', 'ideal', 'pending', 't');`);
  mockSecrets.set('mail.token.1', '{"accessToken":"a"}');
  mockDb.bytes = new Uint8Array(raw.serialize());
  const r = await exportBackup(db, { includeImages: false, now: NOW });
  await restoreBackup(db, r.uri, 'correct horse');
  const restored = new Database(Buffer.from(mockDb.replaced!));
  const count = (t: string) => (restored.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n;
  expect([count('mail_messages'), count('mail_accounts'), count('mail_senders'), count('purchases')]).toEqual([0, 0, 1, 1]);
  expect((raw.prepare('SELECT count(*) AS n FROM mail_messages').get() as { n: number }).n).toBe(1); // this phone keeps its own
  expect(new TextDecoder().decode(mockFolder.get(r.name)!.bytes)).not.toContain('accessToken');
});

// Mail triage (T6 ruling): tasks travel like purchases, without their link to the scrubbed mail messages — also
// where foreign keys are not enforced, so a dangling id can never point at a later message.
test('a backup keeps the tasks but drops their mail message id', async () => {
  const { raw } = await ready();
  raw.exec(`INSERT INTO mail_messages (mail_account_id, message_id, sender, subject, received_at) VALUES (1, 'm1', 'praktijk@tandarts.nl', 'Uw afspraak', 't');
    INSERT INTO tasks (source, mail_message_id, kind, title, sender, confidence, created_at) VALUES ('mail', 1, 'appointment', 'Tandarts', 'praktijk@tandarts.nl', 0.9, 't');`);
  const copy = new Database(raw.serialize());
  copy.pragma('foreign_keys = OFF');
  copy.exec(BACKUP_SCRUB.join(';\n'));
  expect(copy.prepare('SELECT title, mail_message_id AS m FROM tasks').all()).toEqual([{ title: 'Tandarts', m: null }]);
  expect((copy.prepare('SELECT count(*) AS n FROM mail_messages').get() as { n: number }).n).toBe(0);
  copy.close();
});

// Review B3: the task's source reference survives the scrub, so a resync after a restore finds it again.
test('a backup keeps each task\'s source reference, filled in from its mail first when it had none', async () => {
  const { raw, db } = await ready();
  raw.exec(`INSERT INTO mail_accounts (provider, address, display, status, secret_ref, created_at) VALUES ('gmail_api', 'jan@gmail.com', 'j', 'connected', 'mail.token.1', 't');
    INSERT INTO mail_messages (mail_account_id, message_id, sender, subject, received_at) VALUES (1, 'm1', 'praktijk@tandarts.nl', 'Uw afspraak', 't');
    INSERT INTO tasks (source, mail_message_id, kind, title, sender, confidence, created_at) VALUES ('mail', 1, 'appointment', 'Tandarts', 'praktijk@tandarts.nl', 0.9, 't');`);
  const serialize = mockPlatform.serializeDb;
  mockPlatform.serializeDb = async () => new Uint8Array(raw.serialize()); // the live database, as on the phone
  try {
    const r = await exportBackup(db, { includeImages: false, now: NOW });
    await restoreBackup(db, r.uri, 'correct horse');
  } finally {
    mockPlatform.serializeDb = serialize;
  }
  const restored = new Database(Buffer.from(mockDb.replaced!));
  expect(restored.prepare('SELECT title, mail_message_id AS m, source_ref AS ref FROM tasks').all()).toEqual([{ title: 'Tandarts', m: null, ref: sha256Hex('gmail_api:m1') }]);
});

test('restore with the wrong passphrase touches nothing', async () => {
  const { db } = await ready();
  const r = await exportBackup(db, { includeImages: false, now: NOW });
  await expect(restoreBackup(db, r.uri, 'wrong')).rejects.toThrow('wrong-passphrase');
  expect(mockDb.replaced).toBeNull();
  expect(mockReload).not.toHaveBeenCalled();
});

test('restore keeps this phone\'s backup folder and passphrase settings, not the backup\'s', async () => {
  const { db } = await ready();
  // The backup was made on the old phone: its folder, and no passphrase or receipts settings of this phone.
  const old = new Database(':memory:');
  old.exec("CREATE TABLE settings (key text PRIMARY KEY, value text NOT NULL, updated_at text NOT NULL); INSERT INTO settings VALUES ('backup.folderUri', '\"content://old-phone\"', 'x')");
  await setSetting(db, 'backup.folderUri', 'content://new-phone-folder');
  await setSetting(db, 'backup.includeImages', true);
  const blob = await encrypt(pack([{ path: 'db', bytes: new Uint8Array(old.serialize()) }], NOW.toISOString()), 'pw');
  mockFolder.set('kompas-backup-20260101-0900.enc', { bytes: blob, modifiedAt: 1 });
  await restoreBackup(db, 'mem://kompas-backup-20260101-0900.enc', 'pw');
  expect(await getSetting(db, 'backup.folderUri')).toBe('content://new-phone-folder');
  expect(await getSetting(db, 'backup.passphraseSet')).toBe(true);
  expect(await getSetting(db, 'backup.includeImages')).toBe(true);
});

test('an archive without a database is corrupt', async () => {
  const { db } = await ready();
  mockFolder.set('x.enc', { bytes: await encrypt(pack([], NOW.toISOString()), 'pw'), modifiedAt: 1 });
  await expect(restoreBackup(db, 'mem://x.enc', 'pw')).rejects.toThrow('corrupt');
});

test('receipts travel only when includeImages is on', async () => {
  const { db } = await ready();
  mockReceipts.set('receipts/a.jpg', new Uint8Array([1, 2, 3]));
  const without = await exportBackup(db, { includeImages: false, now: NOW });
  const withImages = await exportBackup(db, { includeImages: true, now: new Date('2026-09-27T12:03:00.000Z') });
  expect(withImages.bytes - without.bytes).toBeGreaterThanOrEqual(3);
  mockReceipts.clear();
  await restoreBackup(db, withImages.uri, 'correct horse');
  expect([...mockReceipts.get('receipts/a.jpg')!]).toEqual([1, 2, 3]);
});

test('only the newest 14 backups are kept; other files in the folder are left alone', async () => {
  const { db } = await ready();
  mockFolder.set('notes.txt', { bytes: new Uint8Array(1), modifiedAt: 0 });
  for (let d = 1; d <= 16; d++) await exportBackup(db, { includeImages: false, now: new Date(Date.UTC(2026, 8, d, 10, 0)) });
  const names = [...mockFolder.keys()].filter((n) => n.startsWith('kompas-backup-')).sort();
  expect(names).toHaveLength(14);
  expect(names[0]).toBe('kompas-backup-20260903-1200.enc');
  expect(mockFolder.has('notes.txt')).toBe(true);
}, 60_000); // 16 exports, each an async scrypt: past 5 s under a full parallel run

test('a second backup in the same minute replaces the first', async () => {
  const { db } = await ready();
  await exportBackup(db, { includeImages: false, now: NOW });
  await exportBackup(db, { includeImages: false, now: NOW });
  expect([...mockFolder.keys()]).toEqual(['kompas-backup-20260927-1402.enc']);
});

test('listBackups lists only backups, newest first', async () => {
  const { db } = await ready();
  mockFolder.set('notes.txt', { bytes: new Uint8Array(1), modifiedAt: 0 });
  await exportBackup(db, { includeImages: false, now: new Date('2026-09-20T10:00:00.000Z') });
  await exportBackup(db, { includeImages: false, now: NOW });
  const list = await listBackups(db);
  expect(list.map((b) => b.name)).toEqual(['kompas-backup-20260927-1402.enc', 'kompas-backup-20260920-1200.enc']);
  expect(list[0]).toMatchObject({ uri: 'mem://kompas-backup-20260927-1402.enc', createdAt: NOW.toISOString() });
});

test('listBackups without a folder is empty', async () => {
  const { db } = makeTestDb();
  expect(await listBackups(db)).toEqual([]);
});

// Phase 4 Task 10: the automatic backup after a sync.
describe('automatic backup', () => {
  const now = new Date('2026-09-13T14:02:00+02:00');
  test('shouldBackup: configured and never, or more than 24 h ago', () => {
    expect(shouldBackup(null, now, true)).toBe(true);
    expect(shouldBackup('2026-09-12T13:00:00.000Z', now, true)).toBe(false);
    expect(shouldBackup('2026-09-12T11:00:00.000Z', now, true)).toBe(true);
    expect(shouldBackup(null, now, false)).toBe(false);
  });
  test('prune keeps the newest 14 and ignores other files', () => {
    const files = Array.from({ length: 16 }, (_, i) => ({ name: `kompas-backup-202609${String(i + 1).padStart(2, '0')}-1400.enc` }));
    expect(prune([...files, { name: 'notes.txt' }])).toEqual(['kompas-backup-20260901-1400.enc', 'kompas-backup-20260902-1400.enc']);
    expect(prune(files.slice(0, 3))).toEqual([]);
  });
  test('maybeBackup runs once a day with the remembered passphrase', async () => {
    const { db } = await ready();
    await setSetting(db, 'backup.includeImages', false);
    expect(await maybeBackup(db, NOW)).toBe('done');
    expect([...mockFolder.keys()]).toEqual(['kompas-backup-20260927-1402.enc']);
    expect(await maybeBackup(db, new Date(NOW.getTime() + 3_600_000))).toBe('skipped');
    expect(await maybeBackup(db, new Date(NOW.getTime() + 25 * 3_600_000))).toBe('done');
    expect(mockFolder.size).toBe(2);
  });
  test('maybeBackup skips without a folder or a remembered passphrase, and never throws', async () => {
    const { db } = makeTestDb();
    expect(await maybeBackup(db, NOW)).toBe('skipped');
    await setSetting(db, 'backup.folderUri', 'content://x');
    await setPassphrase(db, 'pw', false);
    expect(await maybeBackup(db, NOW)).toBe('skipped');
    const broken = await ready();
    mockDb.bytes = null as unknown as Uint8Array; // serialize fails
    const spy = jest.spyOn(mockPlatform, 'serializeDb').mockRejectedValueOnce(new Error('disk'));
    expect(await maybeBackup(broken.db, NOW)).toBe('failed');
    spy.mockRestore();
  });
});

// The camera stores photos as receipts/<year>/<uuid>.jpg (capture.ts); older ones sit directly under receipts/.
test('restore writes receipts/<file> and receipts/<year>/<file>; a path that climbs out or into any other folder is skipped', async () => {
  const { raw, db } = await ready();
  const dbBytes = new Uint8Array(raw.serialize());
  const one = new Uint8Array([7]);
  const files = [{ path: 'db', bytes: dbBytes }, ...['receipts/ok.jpg', 'receipts/2026/a1b2.jpg', 'receipts/2026/a1b2-2.jpg', 'receipts/../kompas.db', 'receipts/sub/x.jpg', 'receipts/2026/../x.jpg', 'receipts/2026/sub/x.jpg', 'receipts/2026/..', 'receipts/..', 'receipts/', 'receipts\\..\\y.jpg'].map((path) => ({ path, bytes: one }))];
  mockFolder.set('t.enc', { bytes: await encrypt(pack(files, NOW.toISOString()), 'pw'), modifiedAt: 1 });
  await restoreBackup(db, 'mem://t.enc', 'pw');
  expect([...mockReceipts.keys()]).toEqual(['receipts/ok.jpg', 'receipts/2026/a1b2.jpg', 'receipts/2026/a1b2-2.jpg']);
});

// Settings keyed by a mailbox id (`mail.discoveredAt.<id>`, `mail.accountKind.<id>`) belong to the mailboxes the scrub
// removes, so they go with them; other settings stay.
test('a backup drops the per-mailbox settings with the mailboxes', async () => {
  const { raw } = await ready();
  raw.exec(`INSERT INTO settings (key, value, updated_at) VALUES ('mail.discoveredAt.1', '"2026-09-01"', 't'), ('mail.accountKind.1', '"work"', 't'), ('mailTriage', 'true', 't');`);
  const copy = new Database(raw.serialize());
  copy.exec(BACKUP_SCRUB.join(';\n'));
  const keys = (copy.prepare("SELECT key FROM settings WHERE key LIKE 'mail%' ORDER BY key").all() as { key: string }[]).map((r) => r.key);
  expect(keys).toEqual(['mailTriage']);
  copy.close();
});
