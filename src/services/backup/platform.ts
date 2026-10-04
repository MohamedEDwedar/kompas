import { backupStore } from '@/integrations/backup/registry';
import { log, safeErr } from '@/lib/log';

// Temporary: history.ts and reset.ts delete receipt photos through this until the ImageStore (Task 10).
// The promise resolves once the delete settled (a failure is logged), so callers can await it before a reload.
export const platform = {
  deleteFile: (uri: string): Promise<void> => backupStore().delete(uri).catch((e) => log.warn('photo delete failed', safeErr(e))),
};
