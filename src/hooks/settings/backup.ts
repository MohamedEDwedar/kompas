import { t, tr } from '@/i18n';
import { backupWhen } from '@/i18n/compose';
import { useSettingsSnapshot, type SettingsSnapshot } from '../useSettingsData';
import { formatNumber } from '@/lib/format';
import { currentDigits } from '@/lib/money';
import { amsterdamDay, formatTime, relativeDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import type { BackupEntry } from '@/integrations/backup/BackupService';
import type { KeepHistory } from '@/services/history';

// ---------------------------------------------------------------------------------------------
// Backup (prototype/parts/4-insights-settings.html:234-253, Screen/SettingsBackup)
// ---------------------------------------------------------------------------------------------
export interface BackupModel {
  folder: string;
  // Whether a folder is chosen (Phase 1's pickFolder); without one there is nothing to back up to or restore from.
  folderSet: boolean;
  passphrase: string | undefined;
  includeReceipts: boolean;
  history: { label: string; size: string }[];
  // Dutch-source label of the backup Restore would use ("gisteren 14:00"), for restoreBody().
  restoreFrom: string | null;
  // Keep history (Oct 2026): the window of transactions, receipts and purchases kept on the phone.
  keep: KeepHistory;
}
export function backupModel(lang: Lang): BackupModel {
  return {
    folder: 'Downloads/Kompas',
    folderSet: true,
    passphrase: t('set', lang),
    includeReceipts: true,
    history: [
      { label: t('today-14-02', lang), size: mb(4_200_000, lang) },
      { label: t('yesterday-14-00', lang), size: mb(4_100_000, lang) },
      { label: tr('11 Sep', lang), size: mb(4_100_000, lang) },
    ],
    restoreFrom: 'yesterday 14:00',
    keep: 'all',
  };
}
// Real data (closeout B): Phase 1's `backup.*` settings. A folder shows its last path segment, the
// passphrase "ingesteld" once set, the receipts switch the stored choice (off by default, owner decision
// #6). The history is the folder's own backups (Phase 1 Task 10's listBackups, newest first, the last 5 per
// §5.29); before the folder has been listed, the last backup this phone made. Unset reads "Nog niets".
const mb = (bytes: number, lang: Lang) => `${formatNumber(bytes / 1_000_000, { lang, decimals: 1, digits: currentDigits(lang) })} MB`;
const HISTORY = 5;
export function backupLabel(iso: string, now: Date, lang: Lang): string {
  return backupWhen(relativeDay(amsterdamDay(new Date(iso)), now, 'en'), formatTime(iso, lang), lang);
}
export function realBackupModel(snap: SettingsSnapshot, now: Date, lang: Lang, backups?: BackupEntry[]): BackupModel {
  const { folderUri, passphraseSet, includeImages, lastAt, lastBytes } = snap.backup;
  const nothing = t('nothing-yet', lang);
  const history = backups?.length
    ? backups.slice(0, HISTORY).map((b) => ({ label: backupLabel(b.createdAt, now, lang), size: mb(b.bytes, lang) }))
    : lastAt ? [{ label: backupLabel(lastAt, now, lang), size: lastBytes != null ? mb(lastBytes, lang) : '' }] : [];
  return {
    folder: folderUri ? decodeURIComponent(folderUri).split(/[/:]/).filter(Boolean).pop() ?? folderUri : nothing,
    folderSet: !!folderUri,
    passphrase: passphraseSet ? t('set', lang) : nothing,
    includeReceipts: includeImages,
    history,
    restoreFrom: lastAt ? backupLabel(lastAt, now, 'en') : null,
    keep: snap.backup.keep,
  };
}
export function useBackup(backups?: BackupEntry[]): BackupModel | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const snap = useSettingsSnapshot();
  return demo ? backupModel(lang) : snap && realBackupModel(snap, now, lang, backups);
}
