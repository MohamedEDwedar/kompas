import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AboutLockup } from '@/components/AboutLockup';
import { Card } from '@/components/Card';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { log, safeErr } from '@/lib/log';
import { useTheme } from '@/lib/theme';
import { urlOpener } from '@/platform/registry';
import { useSession } from '@/state/session';
import { useAbout } from '@/hooks/settings/about';
import { t } from '@/i18n';

const GOOGLE_TRANSLATE = 'https://translate.google.com';
const GOOGLE_DISCLAIMER = 'THIS SERVICE MAY CONTAIN TRANSLATIONS POWERED BY GOOGLE. GOOGLE DISCLAIMS ALL WARRANTIES RELATED TO THE TRANSLATIONS, EXPRESS OR IMPLIED, INCLUDING ANY WARRANTIES OF ACCURACY, RELIABILITY, AND ANY IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.';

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
        {/* Google asks for its name, a link and this disclaimer, word for word and in English, in every app that shows its translations (P-6). */}
        <View style={{ marginTop: 16 }}>
          <List card>
            <ListRow title={t('google-translate', lang)} chevron onPress={() => { urlOpener().open(GOOGLE_TRANSLATE).catch((e: unknown) => log.error('about link failed', safeErr(e))); }} />
          </List>
        </View>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{t('google-translates-some-texts-in-kompas-a-transla', lang)}</Txt>
        <LtrText style="small" color={color['ink-3']} textStyle={{ marginTop: 8, marginHorizontal: 4, textAlign: 'left' }}>{GOOGLE_DISCLAIMER}</LtrText>
      </ScrollView>
    </View>
  );
}
