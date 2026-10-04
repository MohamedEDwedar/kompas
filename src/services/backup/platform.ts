import { backupStore } from '@/integrations/backup/registry';
import { log } from '@/lib/log';

// Temporary: history.ts and reset.ts delete receipt photos through this until the ImageStore (Task 10).
export const platform = {
  deleteFile: (uri: string): void => { void backupStore().delete(uri).catch((e) => log.warn('photo delete failed', String(e))); },
};
