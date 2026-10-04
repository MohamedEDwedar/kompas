import { BackupStoreError, type BackupStore } from '../../types';

// Backups are an Android feature (a folder grant, the on-disk database); the web build only runs the demo, which
// never reaches the service. Every write says so with a typed error instead of pretending.
const unavailable = async (): Promise<never> => { throw new BackupStoreError('unavailable'); };
export const unavailableBackupStore: BackupStore = {
  pickDestination: async () => null,
  list: async () => [],
  write: unavailable,
  read: unavailable,
  delete: unavailable,
};
export const folderStore = unavailableBackupStore;
