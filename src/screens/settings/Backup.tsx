import { useState } from 'react';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { RowChevron } from '@/components/Icon';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/Button';
import { PickRow } from '@/components/PickRow';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useActionToast } from '@/hooks/useActionToast';
import { backupLabel, useBackup, type BackupModel } from '@/hooks/settings/backup';
import { useBackupActions, useBackupList, useKeepHistory } from '@/hooks/useBackup';
import { useSettingWrite } from '@/hooks/useSettingWrite';
import { useSharing } from '@/hooks/useSharing';
import { useClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { backupMade, historyBody, restoreBody, restoreBodyFile } from '@/i18n/compose';
import { historyCutoff, type KeepHistory } from '@/services/history';
import { fileNameOf } from '@/lib/fileName';

const KEEPS: KeepHistory[] = ['1y', '2y', 'all'];
const KEEP_LABEL = { '1y': '1-year', '2y': '2-years', all: 'everything' } as const;
const KEEP_SUB = { '1y': 'enough-for-budgets-and-monthly-costs', '2y': 'also-compares-with-the-same-month-last-year', all: 'nothing-is-removed' } as const;

export function Backup() {
  const backup = useBackup(useBackupList());
  return backup ? <BackupScreen backup={backup} /> : null;
}

function BackupScreen({ backup }: { backup: BackupModel }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space, size } = useTheme();
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const showToast = useOverlay((s) => s.showToast);
  const openSheet = useOverlay((s) => s.openSheet);
  const now = useClock();
  // The demo keeps the prototype's canned toasts; outside demo every action runs the real backup service
  // (Phase 1 Task 10) and says what happened.
  const actionToast = useActionToast();
  const actions = useBackupActions();
  const write = useSettingWrite();
  const keepHistory = useKeepHistory();
  const { model: sharing } = useSharing();
  const [includeReceipts, setIncludeReceipts] = useState(backup.includeReceipts);
  // Outside demo the switch is the stored choice (exportBackup takes it when backing up).
  const onIncludeReceipts = (v: boolean) => {
    setIncludeReceipts(v);
    if (!demo) void write('backup.includeImages', v);
  };
  // Keep history: a shorter window asks first (dlg-history, Cancel focused); a longer one just saves. Outside demo
  // the old rows go at once, and the next import and sync keep to the window.
  const [keep, setKeep] = useState(backup.keep);
  async function saveKeep(k: KeepHistory) {
    setKeep(k);
    if (demo) return;
    try {
      if (await keepHistory(k, now)) {
        showToast(t('history-removed', lang));
      }
    } catch (e) {
      log.error('history.prune failed', e);
    }
  }
  const onKeep = (i: number) => {
    const k = KEEPS[i];
    if (KEEPS.indexOf(k) >= KEEPS.indexOf(keep)) return void saveKeep(k);
    openDialog('history', {
      title: t(k === '1y' ? 'remove-history-older-than-1-year' : 'remove-history-older-than-2-years', lang),
      body: historyBody(historyCutoff(k, now)!, lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: t('remove', lang), variant: 'danger', onPress: () => { closeDialog(); if (demo) actionToast(t('history-removed', lang)); void saveKeep(k); } },
      ],
    });
  };
  // Until a folder is chosen there is nothing to back up to, and the toast says so.
  const noFolder = !demo && !backup.folderSet;

  const chooseFolder = demo ? undefined : () => { actions.chooseFolder().catch((e) => log.error('backup.pickFolder failed', e)); };
  const choosePassphrase = () => openSheet('passphrase', { mode: 'set' });

  async function backupNow() {
    if (demo) return actionToast(t('backup-made-4-2-mb', lang));
    if (noFolder) return showToast(t('choose-a-folder-first', lang));
    try {
      const r = await actions.backupNow(includeReceipts);
      if ('needsPassphrase' in r) openSheet('passphrase', { mode: 'backup', includeImages: includeReceipts });
      else showToast(backupMade(r.made.bytes, lang));
    } catch (e) {
      log.error('backup.export failed', e);
      showToast(t('backup-failed-try-again', lang));
    }
  }

  // `from` is the backup's Dutch date label, or the file's own name when the name carries no date.
  const confirmRestore = (from: { when: string } | { fileName: string }, onConfirm: () => void) =>
    openDialog('restore', {
      title: t('restore-backup', lang),
      body: 'when' in from ? restoreBody(from.when, lang) : restoreBodyFile(from.fileName, lang),
      ...(sharing?.household && { more: t('your-household-is-not-in-a-backup-what-you-owe-e', lang) }),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: t('restore', lang), variant: 'danger', onPress: () => { closeDialog(); onConfirm(); } },
      ],
    });

  // Restore: pick the backup file → confirm (the dialog names the backup's date) → its passphrase. A fresh
  // install has no folder yet, so restoring does not need one.
  async function restore() {
    if (demo) {
      if (!backup.restoreFrom) return actionToast(t('restored', lang));
      return confirmRestore({ when: backup.restoreFrom }, () => actionToast(t('restored', lang)));
    }
    let file: Awaited<ReturnType<typeof actions.pickRestoreFile>>;
    try {
      file = await actions.pickRestoreFile();
    } catch (e) {
      log.error('backup.pickFile failed', e);
      return showToast(t('couldn-t-read-the-file', lang));
    }
    if (!file) return;
    const { uri, createdAt } = file;
    confirmRestore(createdAt ? { when: backupLabel(createdAt, now, 'en') } : { fileName: fileNameOf(uri) }, () => openSheet('passphrase', { mode: 'restore', fileUri: uri }));
  }

  return (
    <View testID="screen-settings-backup" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('backup', lang)}</Txt>

        <View style={{ marginTop: 16 }}>
          <List card>
            {/* fix round 1, item 3: the folder path is a technical string like an IBAN/amount — LtrText,
                not a plain (bidi-reorderable) value, same treatment as the history rows' sizes below. */}
            <ListRow
              title={t('folder', lang)}
              onPress={chooseFolder}
              right={
                <>
                  <LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>{backup.folder}</LtrText>
                  <RowChevron />
                </>
              }
            />
            <ListRow title={t('passphrase', lang)} value={backup.passphrase} chevron onPress={choosePassphrase} />
            <Switch value={includeReceipts} onChange={onIncludeReceipts} label={t('include-receipts', lang)} />
          </List>
        </View>

        <Button label={t('back-up-now', lang)} variant="primary" style={{ marginTop: 24 }} onPress={() => { void backupNow(); }} />

        <SectionHeader title={t('latest-backups', lang)} />
        <List card>
          {backup.history.length === 0 && (
            <View style={{ minHeight: size.row, justifyContent: 'center' }}>
              <Txt style="meta" color={color['ink-2']}>{t('nothing-yet', lang)}</Txt>
            </View>
          )}
          {backup.history.map((h, i) => (
            <ListRow key={i} title={h.label} right={<LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{h.size}</LtrText>} />
          ))}
        </List>

        <Button label={t('restore', lang)} variant="secondary" style={{ marginTop: 24 }} onPress={() => { void restore(); }} />

        <SectionHeader title={t('keep-history', lang)} />
        {/* `.pick-list` (prototype HistoryPicker): each choice says what it keeps; the chosen one is ticked in brand. */}
        <List card>
          {KEEPS.map((k, i) => (
            <PickRow key={k} testID={`keep-${k}`} selected={k === keep} onPress={() => onKeep(i)}
              title={<Txt weight="500" color={k === keep ? color.brand : color.ink}>{t(KEEP_LABEL[k], lang)}</Txt>}
              sub={t(KEEP_SUB[k], lang)} />
          ))}
        </List>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('transactions-and-receipts-older-than-this-are-re', lang)}</Txt>
        <View style={{ marginTop: 24 }}>
          <List card>
            <ListRow title={t('reset-data', lang)} tile={{ icon: 'trash', color: categoryColor(CATEGORY_KEY.other) }} chevron onPress={() => router.push('/settings/reset')} />
          </List>
        </View>
      </ScrollView>
    </View>
  );
}
