import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { useSession } from '@/state/session';
import { backupInstant, exportBackup, hasRememberedPassphrase, listBackups, pickFolder, type BackupEntry } from '@/services/backup/BackupService';

// Settings → Back-up outside demo (Phase 1 Task 10). Backups are phone-only (§5.29): on web the list is empty
// and nothing here is reached, because the web build only runs the demo.
export function useBackupList(): BackupEntry[] | undefined {
  const demo = useSession((s) => s.demo);
  return useQuery({ queryKey: ['backups'], enabled: !demo && Platform.OS !== 'web', queryFn: () => listBackups(getDb()) }).data;
}

export type BackupNow = { made: { bytes: number } } | { needsPassphrase: true };

export function useBackupActions() {
  const client = useQueryClient();
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: ['settings-snapshot'] });
    await client.invalidateQueries({ queryKey: ['backups'] });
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
      const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (res.canceled || !res.assets.length) return null;
      return { uri: res.assets[0].uri, createdAt: backupInstant(res.assets[0].name) };
    },
  };
}
