import { useRouter, type Href } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Txt } from '@/components/primitives/Txt';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useSources } from '@/hooks/settings/sources';
import { goBack } from '@/navigation/goBack';
import { t } from '@/i18n';
import { Button } from '@/components/Button';
import { useReconnect } from '@/hooks/useReconnect';

// prototype frame settings-sources (Screen/SettingsSources; ?state=status is sources-status): every input in one place, each with its state.
export function SettingsSources() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const { rows, notPlaced } = useSources();
  const reconnect = useReconnect();
  return (
    <View testID={state === 'status' ? 'screen-sources-status' : 'screen-settings-sources'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('sources', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{t('everything-kompas-reads-for-you-each-one-records', lang)}</Txt>
        <View style={{ marginTop: 16 }}>
          <List card>
            {rows.map((r) => (
              <ListRow key={r.key} two={!!r.sub} title={r.label} sub={r.sub} tile={r.tile} chevron={!r.renew}
                chip={r.chip === 'connected' ? { label: t('connected', lang), status: 'fine' } : r.chip ? { label: t('sign-in-again', lang), status: 'tight' } : undefined}
                action={r.renew && <Button label={t('reconnect', lang)} variant="text" padding={0} onPress={() => reconnect(r.renew!)} />}
                onPress={() => router.push(r.route as Href)} />
            ))}
          </List>
        </View>
        {notPlaced.length > 0 && (
          <>
            <SectionHeader title={t('not-placed-yet', lang)} />
            <List card>
              {notPlaced.map((n) => <ListRow key={n.label} two title={n.label} sub={n.count} tile={{ icon: 'tag', color: categoryColor(CATEGORY_KEY.other) }} chevron onPress={() => router.push(n.route as Href)} />)}
            </List>
          </>
        )}
      </ScrollView>
    </View>
  );
}
