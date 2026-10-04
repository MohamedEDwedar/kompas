import { capabilities } from '@/platform/capabilities';
import { filePicker } from '@/platform/registry';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { useSession } from '@/state/session';
import { backupInstant, exportBackup, hasRememberedPassphrase, listBackups, pickFolder, restoreBackup, setPassphrase, type BackupEntry } from '@/integrations/backup/BackupService';
import { applyKeepHistory, KEEP_HISTORY, type KeepHistory } from '@/services/history';
import { useSettingWrite } from './useSettingWrite';
import { invalidate, qk } from './queryKeys';

// Settings → Back-up outside demo (Phase 1 Task 10). Backups are phone-only (§5.29): on web the list is empty
// and nothing here is reached, because the web build only runs the demo.
export function useBackupList(): BackupEntry[] | undefined {
  const demo = useSession((s) => s.demo);
  return useQuery({ queryKey: [qk.backups], enabled: !demo && capabilities.backup, queryFn: () => listBackups(getDb()) }).data;
}

/** Keep history: stores the window, removes the rows older than it and refreshes everything. Resolves true when rows went. */
export function useKeepHistory() {
  const client = useQueryClient();
  const write = useSettingWrite();
  return async (k: KeepHistory, now: Date): Promise<boolean> => {
    await write(KEEP_HISTORY, k);
    if (!(await applyKeepHistory(getDb(), now))) return false;
    await invalidate(client, 'import');
    return true;
  };
}

/** The Passphrase sheet's actions: restore a file, or store a passphrase (and, in `backup` mode, back up with it). */
export function usePassphraseActions() {
  const client = useQueryClient();
  return {
    restore: (fileUri: string, passphrase: string) => restoreBackup(getDb(), fileUri, passphrase),
    async save(passphrase: string, remember: boolean, backup?: { includeImages: boolean }): Promise<{ bytes: number } | null> {
      const db = getDb();
      await setPassphrase(db, passphrase, remember);
      await invalidate(client, 'settings');
      if (!backup) return null;
      const r = await exportBackup(db, { includeImages: backup.includeImages, passphrase });
      await invalidate(client, 'backup');
      return { bytes: r.bytes };
    },
  };
}

export type BackupNow = { made: { bytes: number } } | { needsPassphrase: true };

export function useBackupActions() {
  const client = useQueryClient();
  const refresh = async () => {
    await invalidate(client, 'backup');
  };
  return {
    async chooseFolder(): Promise<void> {
      if (await pickFolder(getDb())) await refresh();
    },
    // Backs up with the remembered passphrase; without one the screen asks for it (the Passphrase sheet).
    async backupNow(includeImages: boolean): Promise<BackupNow> {
      if (!(await hasRememberedPassphrase())) return { needsPassphrase: true };
      const r = await exportBackup(getDb(), { includeImages });
      await refresh();
      return { made: { bytes: r.bytes } };
    },
    // The backup file to restore from, and the instant its name stands for (null for a renamed file).
    async pickRestoreFile(): Promise<{ uri: string; createdAt: string | null } | null> {
      const file = await filePicker().pick({});
      return file && { uri: file.uri, createdAt: backupInstant(file.name) };
    },
  };
}
