import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AboutLockup } from '@/components/AboutLockup';
import { Card } from '@/components/Card';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useAbout } from '@/hooks/settings/about';
import { t } from '@/i18n';

// prototype/parts/4c-extra-screens.html:201-226, Screen/SettingsAbout. Licences/Privacy rows carry a
// chevron in the prototype but no onclick (no `sh-licenses`/`sh-privacy` sheet exists, and no
// `binnenkort` string id exists in i18n/*.json for a toast) — task-3-brief.md Step 4's "else no-op":
// both rows render inert, matching the prototype exactly rather than inventing a destination.
export function About() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const about = useAbout();

  return (
    <View testID="screen-settings-about" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <AboutLockup />
        <Card style={{ marginTop: 16, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center' }}>
          <Txt weight="500" textStyle={{ textAlign: 'center' }}>{t('your-data-is-stored-on-this-phone-not-on-a-serve', lang)}</Txt>
          <Txt style="meta" color={color['ink-2']} textStyle={{ textAlign: 'center' }}>{t('what-goes-to-services-you-switch-on-is-listed-un', lang)}</Txt>
        </Card>
        <View style={{ marginTop: 16 }}>
          <List card>
            <ListRow title={t('version', lang)} value={about.version} />
            {about.server && <ListRow title={t('server', lang)} value={about.server} />}
            <ListRow title={t('licences', lang)} chevron />
            <ListRow title={t('privacy', lang)} chevron />
          </List>
        </View>
      </ScrollView>
    </View>
  );
}
