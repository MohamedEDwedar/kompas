import type { Db } from '@/data/db';
import { keepNames, privateNames } from '@/data/repos/privateNames';
import { getSetting, setSetting } from '@/data/repos/settings';
import { memberNames } from '@/data/repos/shareMembers';
import { backfillSourceRefs } from '@/data/repos/tasks';
import { log } from '@/lib/log';
import { clearHousehold, getHousehold } from '@/sharing/repo';
import { pack, unpack } from './archive';
import { BackupError, decrypt, encrypt } from './crypto';
import { secretStore } from '@/integrations/secrets/registry';
import { appReload } from '@/platform/registry';
import cfg from '../../../config/backup.json';
import { secretKey } from '@/integrations/secrets/keys';
import type { SecretStore } from '@/integrations/secrets/types';
import { backupStore, databaseSnapshot, photoVault } from './registry';
import type { BackupStore, DatabaseSnapshot, PhotoVault } from './types';

// Phase 1 Task 10: encrypted backups to the folder the owner picked (Storage Access Framework on Android).
// Settings hold only `backup.*` facts (folder, "passphrase set", receipts switch, the last run); the
// passphrase itself is in the keystore, and only when the owner asked it to be remembered.
const SECRET = secretKey.backupPassphrase;
const KEEP = cfg.keep;
const NAME = /^kompas-backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\.enc$/;

const AMS = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: cfg.timeZone });
function amsParts(d: Date) {
  const p = Object.fromEntries(AMS.formatToParts(d).map((x) => [x.type, x.value]));
  return { y: p.year, m: p.month, d: p.day, h: p.hour === '24' ? '00' : p.hour, min: p.minute };
}

// kompas-backup-yyyyMMdd-HHmm.enc, in the Europe/Amsterdam clock the rest of the app shows times in.
export function backupName(now: Date): string {
  const p = amsParts(now);
  return `kompas-backup-${p.y}${p.m}${p.d}-${p.h}${p.min}.enc`;
}

// The instant a backup name stands for (its Amsterdam wall-clock time), for the history list.
export function backupInstant(name: string): string | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const p = amsParts(new Date(wall));
  const offset = Date.UTC(+p.y, +p.m - 1, +p.d, +p.h, +p.min) - wall;
  return new Date(wall - offset).toISOString();
}




/** The backups to delete: every kompas-backup-*.enc but the newest `keep` (names sort by their time). */
export function prune(files: { name: string }[], keep = KEEP): string[] {
  return files.map((f) => f.name).filter((n) => NAME.test(n)).sort().reverse().slice(keep).reverse();
}

/** A backup is due when one can run (folder + remembered passphrase) and the last is over a day old. */
export function shouldBackup(lastBackupAt: string | null, now: Date, configured: boolean): boolean {
  if (!configured) return false;
  return lastBackupAt == null || now.getTime() - Date.parse(lastBackupAt) > 24 * 3_600_000;
}

/**
 * Phase 4: the last step of a sync. Runs at most once a day and only when it needs nothing from the owner
 * (a folder and a remembered passphrase); a failure is logged and reported, never thrown into the sync.
 */

export interface BackupEntry {
  name: string;
  uri: string;
  bytes: number;
  createdAt: string;
}

// Phone spec §25.6: nothing from mail travels beyond purchases and senders — not the messages seen (subjects,
// senders) and not the mailboxes (their tokens stay in this phone's keystore; a restored phone reconnects).
// Tasks from mail travel like purchases, but lose their message id first: a dangling id could block a later
// message's task (unique) or open the wrong mail (mail triage, T6 ruling). They keep source_ref (a hash of provider
// and provider message id, review B3), so a resync after a restore does not make them again.
// Mailboxes (and their messages) never travel; neither do the settings keyed by a mailbox id.
export const BACKUP_SCRUB = [
  'UPDATE tasks SET mail_message_id = NULL',
  'DELETE FROM mail_messages',
  'DELETE FROM mail_accounts',
  "DELETE FROM settings WHERE key LIKE 'mail.discoveredAt.%' OR key LIKE 'mail.accountKind.%'",
];


// A receipt photo is a plain file under receipts/ or under a year folder there (receipts/<year>/<uuid>.jpg, as
// capture.ts stores them): a name that climbs out (".."), into any other folder, or uses a backslash is skipped so
// a tampered archive cannot write outside the receipts directory.
const isReceiptPath = (path: string) => {
  const m = /^receipts\/(?:\d{4}\/)?([^/\\]+)$/.exec(path);
  return !!m && m[1] !== '.' && m[1] !== '..';
};

export interface BackupDeps {
  store: BackupStore;
  secrets: SecretStore;
  db: DatabaseSnapshot;
  photos: PhotoVault;
  reload(): Promise<void>;
  config?: { keep?: number };
}

/** The service on its ports. Deps may be a thunk: the default instance builds its adapters on first use. */
export function makeBackupService(deps: BackupDeps | (() => BackupDeps)) {
  const d = () => (typeof deps === 'function' ? deps() : deps);

  async function pickFolder(db: Db): Promise<string | null> {
    const uri = await d().store.pickDestination();
    if (uri) await setSetting(db, 'backup.folderUri', uri);
    return uri;
  }

  async function setPassphrase(db: Db, passphrase: string, remember: boolean): Promise<void> {
    if (remember) await d().secrets.set(SECRET, passphrase);
    else await d().secrets.delete(SECRET);
    await setSetting(db, 'backup.passphraseSet', true);
  }

  // Whether a backup can run without asking for the passphrase first.
  async function hasRememberedPassphrase(): Promise<boolean> {
    return !!(await d().secrets.get(SECRET));
  }

  async function maybeBackup(db: Db, now: Date): Promise<'skipped' | 'done' | 'failed'> {
    try {
      const configured = !!(await getSetting<string>(db, 'backup.folderUri')) && (await hasRememberedPassphrase());
      if (!shouldBackup(await getSetting<string>(db, 'backup.lastAt'), now, configured)) return 'skipped';
      await exportBackup(db, { includeImages: (await getSetting<boolean>(db, 'backup.includeImages')) ?? false, now });
      return 'done';
    } catch (e) {
      log.error('backup.auto failed', String(e));
      return 'failed';
    }
  }

  async function listBackups(db: Db): Promise<BackupEntry[]> {
    const folder = await getSetting<string>(db, 'backup.folderUri');
    if (!folder) return [];
    return (await d().store.list(folder))
      .filter((f) => NAME.test(f.name))
      .sort((a, b) => b.name.localeCompare(a.name))
      .map((f) => ({ name: f.name, uri: f.ref, bytes: f.bytes, createdAt: backupInstant(f.name)! }));
  }

  async function exportBackup(db: Db, opts: { includeImages: boolean; passphrase?: string; now?: Date }): Promise<{ uri: string; bytes: number; name: string }> {
    const folder = await getSetting<string>(db, 'backup.folderUri');
    if (!folder) throw new BackupError('no-folder');
    const passphrase = opts.passphrase ?? (await d().secrets.get(SECRET));
    if (!passphrase) throw new BackupError('no-passphrase');
    const now = opts.now ?? new Date();

    await backfillSourceRefs(db); // before the scrub drops the mail rows it is read from
    const files = [{ path: 'db', bytes: await d().db.scrub(await d().db.serialize(), BACKUP_SCRUB) }, ...(opts.includeImages ? await d().photos.readAll() : [])];
    const blob = await encrypt(pack(files, now.toISOString()), passphrase);
    const name = backupName(now);
    // A second backup in the same minute replaces the first rather than becoming "… (1).enc".
    for (const f of await d().store.list(folder)) if (f.name === name) await d().store.delete(f.ref);
    const uri = await d().store.write(folder, name, blob);

    const listed = await d().store.list(folder);
    for (const name of prune(listed, d().config?.keep ?? KEEP)) {
      try {
        await d().store.delete(listed.find((f) => f.name === name)!.ref);
      } catch (e) {
        log.warn('backup.prune failed', { name, error: String(e) });
      }
    }
    await setSetting(db, 'backup.lastAt', now.toISOString());
    await setSetting(db, 'backup.lastBytes', blob.length);
    log.info('backup.export', { name, bytes: blob.length, files: files.length });
    return { uri, bytes: blob.length, name };
  }

  // Replaces this phone's data with the backup's, then reloads the app. Nothing is touched until the file has
  // decrypted and unpacked. This phone's own backup settings (its folder grant, whether a passphrase is set,
  // the receipts switch) are kept: the backup's may name a folder this install has no permission for. API
  // keys are not in backups; the AI screen shows them missing.
  async function restoreBackup(db: Db, fileUri: string, passphrase: string): Promise<void> {
    const { files } = unpack(await decrypt(await d().store.read(fileUri), passphrase));
    const dbFile = files.find((f) => f.path === 'db');
    if (!dbFile) throw new BackupError('corrupt');
    const keep = await Promise.all((['backup.folderUri', 'backup.passphraseSet', 'backup.includeImages'] as const).map(async (k) => [k, await getSetting(db, k)] as const));

    const keyGens = (await getHousehold(db))?.keyGen ?? 0; // this phone's keys, whatever household the backup holds
    // The backup may be older than a name on this phone, and the translation key is still here. When this phone's list cannot
    // be read, the backup's takes its place, with who is in the household here.
    const names = (await privateNames(db)) ?? (await memberNames(db));
    // The translation key is this phone's own, in its keystore, and so is what Google said of it; and "As received" here holds, whatever a backup from before it says (S-41).
    const [asReceived, refused] = [(await getSetting(db, 'translate.mode')) === 'original', (await getSetting(db, 'translate.keyRefused')) === true];
    await d().db.replace(dbFile.bytes);
    await clearHousehold(db, keyGens); // a backup never holds keys: the phone re-joins by QR
    await keepNames(db, names);
    if (asReceived) await setSetting(db, 'translate.mode', 'original');
    if (refused !== ((await getSetting(db, 'translate.keyRefused')) === true)) await setSetting(db, 'translate.keyRefused', refused);
    for (const [k, v] of keep) if (v != null) await setSetting(db, k, v);
    await d().photos.writeAll(files.filter((f) => isReceiptPath(f.path)));
    log.info('backup.restore', { files: files.length });
    await d().reload();
  }

  return { pickFolder, setPassphrase, hasRememberedPassphrase, maybeBackup, listBackups, exportBackup, restoreBackup };
}

const backupService = makeBackupService(() => ({
  store: backupStore(),
  secrets: secretStore(),
  db: databaseSnapshot(),
  photos: photoVault(),
  reload: () => appReload().reload(),
}));
export const { pickFolder, setPassphrase, hasRememberedPassphrase, maybeBackup, listBackups, exportBackup, restoreBackup } = backupService;
