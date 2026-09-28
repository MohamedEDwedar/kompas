import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import * as Updates from 'expo-updates';
import { DevSettings } from 'react-native';
import { replaceDb, scrubSerialized, serializeDb } from '@/data/db';
import type { ArchiveFile } from './archive';

// Everything the backup service needs from the phone, behind one seam so the service itself runs in node
// tests: the live database, the SAF folder the owner picked, the keystore, the receipt photos and a reload.
export interface BackupPlatform {
  serializeDb(): Promise<Uint8Array>;
  /** A copy of a serialized database with `sql` run on it (the live database is not touched). */
  scrubDb(bytes: Uint8Array, sql: string[]): Promise<Uint8Array>;
  replaceDb(bytes: Uint8Array): Promise<void>;
  pickFolder(): Promise<string | null>;
  listFolder(folderUri: string): { name: string; uri: string; bytes: number; modifiedAt: number | null }[];
  writeFile(folderUri: string, name: string, bytes: Uint8Array): string;
  readFile(uri: string): Promise<Uint8Array>;
  deleteFile(uri: string): void;
  readReceipts(): Promise<ArchiveFile[]>;
  writeReceipts(files: ArchiveFile[]): void;
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string | null): Promise<void>;
  reload(): Promise<void>;
}

// Receipt photos live under the app's documents directory as `receipts/<file>` (receipts.image_path).
const receiptsDir = () => new Directory(Paths.document, 'receipts');

export const platform: BackupPlatform = {
  serializeDb: () => serializeDb('kompas.db'),
  scrubDb: (bytes, sql) => scrubSerialized(bytes, sql),
  replaceDb: (bytes) => replaceDb('kompas.db', bytes),
  async pickFolder() {
    try {
      return (await Directory.pickDirectoryAsync()).uri;
    } catch {
      return null; // the owner closed the picker
    }
  },
  listFolder: (folderUri) =>
    new Directory(folderUri).list().flatMap((e) => (e instanceof File ? [{ name: e.name, uri: e.uri, bytes: e.size ?? 0, modifiedAt: e.modificationTime ?? null }] : [])),
  writeFile(folderUri, name, bytes) {
    const file = new Directory(folderUri).createFile(name, 'application/octet-stream');
    file.write(bytes);
    return file.uri;
  },
  readFile: (uri) => new File(uri).bytes(),
  deleteFile: (uri) => new File(uri).delete(),
  // Photos sit directly under receipts/ (older builds) or in a year folder (receipts/<year>/…, capture.ts).
  async readReceipts() {
    const dir = receiptsDir();
    if (!dir.exists) return [];
    const found: { path: string; file: File }[] = [];
    for (const e of dir.list()) {
      if (e instanceof File) found.push({ path: `receipts/${e.name}`, file: e });
      else if (e instanceof Directory && /^\d{4}$/.test(e.name)) {
        for (const f of e.list()) if (f instanceof File) found.push({ path: `receipts/${e.name}/${f.name}`, file: f });
      }
    }
    return Promise.all(found.map(async ({ path, file }) => ({ path, bytes: await file.bytes() })));
  },
  writeReceipts(files) {
    if (files.length === 0) return;
    const dir = receiptsDir();
    if (!dir.exists) dir.create({ intermediates: true });
    for (const f of files) {
      const rel = f.path.replace(/^receipts\//, '');
      const slash = rel.indexOf('/');
      const parent = slash > 0 ? new Directory(dir, rel.slice(0, slash)) : dir;
      if (!parent.exists) parent.create({ intermediates: true });
      const file = new File(parent, slash > 0 ? rel.slice(slash + 1) : rel);
      if (file.exists) file.delete();
      file.create();
      file.write(f.bytes);
    }
  },
  getSecret: (key) => SecureStore.getItemAsync(key),
  setSecret: (key, value) => (value ? SecureStore.setItemAsync(key, value) : SecureStore.deleteItemAsync(key)),
  async reload() {
    if (__DEV__) DevSettings.reload();
    else await Updates.reloadAsync();
  },
};
