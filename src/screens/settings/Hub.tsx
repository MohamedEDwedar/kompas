import { useRouter, type Href } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useSettingsHub } from '@/hooks/settings/hub';
import { t } from '@/i18n';

// prototype/parts/4-insights-settings.html:132-151, Screen/Settings. Row content (label/value/tile/route,
// demoOnly filtering) all comes from useSettingsHub() (D3 task-2) — this screen only lays it out.
export function Hub() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { rows } = useSettingsHub();

  return (
    <View testID="screen-settings" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('today', lang), onPress: () => goBack(router, '/') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('settings', lang)}</Txt>
        <View style={{ marginTop: 16 }}>
          <List card>
            {rows.map((row) => (
              <ListRow key={row.key} title={row.label} value={row.value} tile={row.tile} chevron onPress={() => router.push(row.route as Href)} />
            ))}
          </List>
        </View>
      </ScrollView>
    </View>
  );
}
