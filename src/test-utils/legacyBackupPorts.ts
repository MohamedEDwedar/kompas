import { __setSecretStoreForTests } from '@/integrations/secrets/registry';
import { __setPlatformForTests } from '@/platform/registry';
import { __setBackupForTests } from '@/integrations/backup/registry';
import type { ArchiveFile } from '@/integrations/backup/archive';

// Test helper: the old one-object phone mock (a folder, a keystore, photos, a reload) wired onto the service's ports,
// so the ported service tests keep their expectations.
export interface LegacyPlatform {
  serializeDb(): Promise<Uint8Array>;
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

export function installLegacyPorts(p: LegacyPlatform): void {
  __setBackupForTests({
    store: {
      pickDestination: () => p.pickFolder(),
      list: async (d) => p.listFolder(d).map((f) => ({ name: f.name, ref: f.uri, bytes: f.bytes, modifiedAt: f.modifiedAt })),
      write: async (d, n, b) => p.writeFile(d, n, b),
      read: (r) => p.readFile(r),
      delete: async (r) => p.deleteFile(r),
    },
    db: { serialize: () => p.serializeDb(), scrub: (b, sql) => p.scrubDb(b, sql), replace: (b) => p.replaceDb(b) },
    photos: { readAll: () => p.readReceipts(), writeAll: async (f) => p.writeReceipts(f) },
  });
  __setSecretStoreForTests({ get: (k) => p.getSecret(k), set: (k, v) => p.setSecret(k, v), delete: (k) => p.setSecret(k, null) });
  __setPlatformForTests({ appReload: { reload: () => p.reload() } });
}
