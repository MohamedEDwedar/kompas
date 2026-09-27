import type { BackupPlatform } from './platform';

// Backups are an Android feature (a SAF folder, the keystore, the on-disk database); the web build only runs
// the demo, which never reaches the service. Every call says so instead of pretending.
const unsupported = (): never => {
  throw new Error('backup is not available on web');
};
export const platform: BackupPlatform = {
  serializeDb: unsupported,
  scrubDb: unsupported,
  replaceDb: unsupported,
  pickFolder: async () => null,
  listFolder: () => [],
  writeFile: unsupported,
  readFile: unsupported,
  deleteFile: unsupported,
  readReceipts: async () => [],
  writeReceipts: unsupported,
  getSecret: async () => null,
  setSecret: unsupported,
  reload: unsupported,
};
