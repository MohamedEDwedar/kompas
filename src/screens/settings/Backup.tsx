import { useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Icon } from '@/components/Icon';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useActionToast } from '@/hooks/useActionToast';
import { backupLabel, useBackup, type BackupModel } from '@/hooks/useSettingsDemo';
import { useBackupActions, useBackupList } from '@/hooks/useBackup';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { useClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { backupMade, restoreBody, restoreBodyFile } from '@/i18n/compose';
import { fileNameOf } from '@/lib/fileName';

export function Backup() {
  const backup = useBackup(useBackupList());
  return backup ? <BackupScreen backup={backup} /> : null;
}

function BackupScreen({ backup }: { backup: BackupModel }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space, size } = useTheme();
  const { openDialog, closeDialog, showToast, openSheet } = useOverlay();
  const now = useClock();
  // The demo keeps the prototype's canned toasts; outside demo every action runs the real backup service
  // (Phase 1 Task 10) and says what happened.
  const actionToast = useActionToast();
  const actions = useBackupActions();
  const [includeReceipts, setIncludeReceipts] = useState(backup.includeReceipts);
  // Outside demo the switch is the stored choice (exportBackup takes it when backing up).
  const onIncludeReceipts = (v: boolean) => {
    setIncludeReceipts(v);
    if (!demo) void setSetting(getDb(), 'backup.includeImages', v);
  };
  // Until a folder is chosen there is nothing to back up to, and the toast says so.
  const noFolder = !demo && !backup.folderSet;

  const chooseFolder = demo ? undefined : () => { actions.chooseFolder().catch((e) => log.error('backup.pickFolder failed', e)); };
  const choosePassphrase = () => openSheet('passphrase', { mode: 'set' });

  async function backupNow() {
    if (demo) return actionToast(t('back-up-gemaakt-4-2-mb', lang));
    if (noFolder) return showToast(t('kies-eerst-een-map', lang));
    try {
      const r = await actions.backupNow(includeReceipts);
      if ('needsPassphrase' in r) openSheet('passphrase', { mode: 'backup', includeImages: includeReceipts });
      else showToast(backupMade(r.made.bytes, lang));
    } catch (e) {
      log.error('backup.export failed', e);
      showToast(t('back-up-mislukt-probeer-het-opnieuw', lang));
    }
  }

  // `from` is the backup's Dutch date label, or the file's own name when the name carries no date.
  const confirmRestore = (from: { whenNl: string } | { fileName: string }, onConfirm: () => void) =>
    openDialog('restore', {
      title: t('back-up-herstellen', lang),
      body: 'whenNl' in from ? restoreBody(from.whenNl, lang) : restoreBodyFile(from.fileName, lang),
      actions: [
        { label: t('annuleren', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: t('herstellen', lang), variant: 'danger', onPress: () => { closeDialog(); onConfirm(); } },
      ],
    });

  // Restore: pick the backup file → confirm (the dialog names the backup's date) → its passphrase. A fresh
  // install has no folder yet, so restoring does not need one.
  async function restore() {
    if (demo) {
      if (!backup.restoreFromNl) return actionToast(t('hersteld', lang));
      return confirmRestore({ whenNl: backup.restoreFromNl }, () => actionToast(t('hersteld', lang)));
    }
    let file: Awaited<ReturnType<typeof actions.pickRestoreFile>>;
    try {
      file = await actions.pickRestoreFile();
    } catch (e) {
      log.error('backup.pickFile failed', e);
      return showToast(t('kon-het-bestand-niet-lezen', lang));
    }
    if (!file) return;
    const { uri, createdAt } = file;
    confirmRestore(createdAt ? { whenNl: backupLabel(createdAt, now, 'nl') } : { fileName: fileNameOf(uri) }, () => openSheet('passphrase', { mode: 'restore', fileUri: uri }));
  }

  return (
    <View testID="screen-settings-backup" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('back-up', lang)}</Txt>

        <View style={{ marginTop: 16 }}>
          <List card>
            {/* fix round 1, item 3: the folder path is a technical string like an IBAN/amount — LtrText,
                not a plain (bidi-reorderable) value, same treatment as the history rows' sizes below. */}
            <ListRow
              title={t('map', lang)}
              onPress={chooseFolder}
              right={
                <>
                  <LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>{backup.folder}</LtrText>
                  <Icon name="chev-r" color={color['ink-3']} />
                </>
              }
            />
            <ListRow title={t('wachtwoordzin', lang)} value={backup.passphrase} chevron onPress={choosePassphrase} />
            <Switch value={includeReceipts} onChange={onIncludeReceipts} label={t('bonnen-meenemen', lang)} />
          </List>
        </View>

        <Button label={t('nu-back-uppen', lang)} variant="primary" style={{ marginTop: 24 }} onPress={() => { void backupNow(); }} />

        <SectionHeader title={t('laatste-back-ups', lang)} />
        <List card>
          {backup.history.length === 0 && (
            <View style={{ minHeight: size.row, justifyContent: 'center' }}>
              <Txt style="meta" color={color['ink-2']}>{t('nog-niets', lang)}</Txt>
            </View>
          )}
          {backup.history.map((h, i) => (
            <ListRow key={i} title={h.label} right={<LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{h.size}</LtrText>} />
          ))}
        </List>

        <Button label={t('herstellen', lang)} variant="secondary" style={{ marginTop: 24 }} onPress={() => { void restore(); }} />
      </ScrollView>
    </View>
  );
}
