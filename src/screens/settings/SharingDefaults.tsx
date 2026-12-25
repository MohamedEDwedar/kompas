import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { RowChevron } from '@/components/Icon';
import { List } from '@/components/List';
import { ListRow, RowValue } from '@/components/ListRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { categoryColor, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useShareDefaults, type DefaultRow } from '@/hooks/useShareDefaults';
import { t, trStored } from '@/i18n';

// prototype/parts/areas/settings-screens.html Screen/SharingDefaults and -Empty (Clarity C8): the split each kind of cost starts with. Only the kinds with one are listed.
export function SharingDefaults() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { openSheet, closeSheet } = useOverlay();
  const { rows } = useShareDefaults();
  if (!rows) return null;
  const edit = (r?: Pick<DefaultRow, 'key' | 'label'>) => openSheet('share-default', r && !demo ? { categoryKey: r.key, label: r.label } : undefined);
  // The demo opens its one sheet; a real phone picks the category first.
  const choose = () => (demo ? edit() : openSheet('category-pick', { group: 'spending', onSelect: (key: string | null, _id?: number, label?: string) => (key ? edit({ key, label: label ?? key }) : closeSheet()) }));
  return (
    <View testID={rows.length ? 'screen-sharing-defaults' : 'screen-sharing-defaults-empty'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('household-2', lang), onPress: () => goBack(router, '/settings/household') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('default-share', lang)}</Txt>
        {!rows.length ? (
          <EmptyState icon="scale" text={t('no-defaults-yet-every-shared-cost-starts-at-50-5', lang)} paddingTop={72} action={{ label: t('choose-a-category', lang), onPress: choose }} />
        ) : (
          <>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('choose-how-each-kind-of-cost-is-shared-you-can-c', lang)}</Txt>
            <View style={{ marginTop: 16 }}>
              <List card>
                {rows.map((r) => (
                  <ListRow
                    key={r.key} title={trStored(r.label, lang)} tile={{ icon: r.icon ?? 'scale', color: categoryColor(r.hue ?? r.key) }}
                    right={<><RowValue ltr={r.ratio != null}>{r.ratio ?? t('by-income', lang)}</RowValue><RowChevron /></>} onPress={() => edit(r)}
                  />
                ))}
              </List>
            </View>
            <Button label={t('choose-a-category', lang)} variant="secondary" style={{ marginTop: 20 }} onPress={choose} />
          </>
        )}
      </ScrollView>
    </View>
  );
}
