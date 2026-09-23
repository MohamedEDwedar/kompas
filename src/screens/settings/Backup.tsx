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
import { useBackup } from '@/hooks/useSettingsDemo';
import { t } from '@/i18n';
import { restoreBody } from '@/i18n/compose';

export function Backup() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openDialog, closeDialog, showToast } = useOverlay();
  const backup = useBackup();
  const [includeReceipts, setIncludeReceipts] = useState(backup.includeReceipts);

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
                  <Icon name="chev-r" size={20} color={color['ink-3']} />
                </>
              }
            />
            <ListRow title={t('wachtwoordzin', lang)} value={backup.passphraseSet ? t('ingesteld', lang) : undefined} chevron />
            <Switch value={includeReceipts} onChange={setIncludeReceipts} label={t('bonnen-meenemen', lang)} />
          </List>
        </View>

        <Button
          label={t('nu-back-uppen', lang)}
          variant="primary"
          style={{ marginTop: 24 }}
          onPress={() => showToast(t('back-up-gemaakt-4-2-mb', lang))}
        />

        <SectionHeader title={t('laatste-back-ups', lang)} />
        <List card>
          {backup.history.map((h, i) => (
            <ListRow key={i} title={h.label} right={<LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{h.size}</LtrText>} />
          ))}
        </List>

        <Button
          label={t('herstellen', lang)}
          variant="secondary"
          style={{ marginTop: 24 }}
          onPress={() =>
            openDialog('restore', {
              title: t('back-up-herstellen', lang),
              body: restoreBody('gisteren 14:00', lang),
              actions: [
                { label: t('annuleren', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
                { label: t('herstellen', lang), variant: 'danger', onPress: () => { closeDialog(); showToast(t('hersteld', lang)); } },
              ],
            })
          }
        />
      </ScrollView>
    </View>
  );
}
