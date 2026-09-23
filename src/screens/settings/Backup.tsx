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
import { useBackup, type BackupModel } from '@/hooks/useSettingsDemo';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { t } from '@/i18n';
import { restoreBody } from '@/i18n/compose';

export function Backup() {
  const backup = useBackup();
  return backup ? <BackupScreen backup={backup} /> : null;
}

function BackupScreen({ backup }: { backup: BackupModel }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space, size } = useTheme();
  const { openDialog, closeDialog, showToast } = useOverlay();
  // The backup run and restore are Phase 1 Task 10: outside demo they say "Nog niet beschikbaar", never a
  // silent no-op and never a result they did not produce.
  const actionToast = useActionToast();
  const [includeReceipts, setIncludeReceipts] = useState(backup.includeReceipts);
  // Outside demo the switch is the stored choice (Phase 1 reads backup.includeImages when backing up).
  const onIncludeReceipts = (v: boolean) => {
    setIncludeReceipts(v);
    if (!demo) void setSetting(getDb(), 'backup.includeImages', v);
  };
  // The backup run and restore arrive with Phase 1 (exportBackup/restoreBackup); outside demo, until a
  // folder is chosen there is nothing to back up to or restore from, and the toast says so.
  const noFolder = !demo && !backup.folderSet;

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
              right={
                <>
                  <LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>{backup.folder}</LtrText>
                  <Icon name="chev-r" color={color['ink-3']} />
                </>
              }
            />
            <ListRow title={t('wachtwoordzin', lang)} value={backup.passphrase} chevron />
            <Switch value={includeReceipts} onChange={onIncludeReceipts} label={t('bonnen-meenemen', lang)} />
          </List>
        </View>

        <Button
          label={t('nu-back-uppen', lang)}
          variant="primary"
          style={{ marginTop: 24 }}
          onPress={() => {
            if (noFolder) showToast(t('kies-eerst-een-map', lang));
            else actionToast(t('back-up-gemaakt-4-2-mb', lang));
          }}
        />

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

        <Button
          label={t('herstellen', lang)}
          variant="secondary"
          style={{ marginTop: 24 }}
          onPress={() => {
            if (noFolder) return showToast(t('kies-eerst-een-map', lang));
            if (!backup.restoreFromNl) return actionToast(t('hersteld', lang));
            openDialog('restore', {
              title: t('back-up-herstellen', lang),
              body: restoreBody(backup.restoreFromNl, lang),
              actions: [
                { label: t('annuleren', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
                { label: t('herstellen', lang), variant: 'danger', onPress: () => { closeDialog(); actionToast(t('hersteld', lang)); } },
              ],
            });
          }}
        />
      </ScrollView>
    </View>
  );
}
