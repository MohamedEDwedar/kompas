import { useRouter } from 'expo-router';
import { Appearance, I18nManager, Platform, ScrollView, View } from 'react-native';
import * as Updates from 'expo-updates';
import { ScreenHeader } from '@/components/ScreenHeader';
import { resolveScheme } from '@/components/AppProviders';
import { Txt } from '@/components/primitives/Txt';
import { FieldShell } from '@/components/primitives/Field';
import { Segmented } from '@/components/Segmented';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang, type ThemeMode } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { t, tr, dirOf } from '@/i18n';

const LANGS: Lang[] = ['en', 'nl', 'ar'];
const THEME_MODES: ThemeMode[] = ['light', 'dark', 'system'];

// prototype/parts/4c-extra-screens.html:201-207, Screen/SettingsLanguage — "this one is real"
// (task-3-brief.md Step 3): language and theme actually change the running app, persisted to the
// `settings` table (setSetting) so a relaunch keeps the choice (AppProviders' usePersistedSettings).
export function Language() {
  const router = useRouter();
  const session = useSession();
  const { lang, themeMode } = session;
  const { color, space } = useTheme();
  const { showToast } = useOverlay();

  function onLang(i: number) {
    const next = LANGS[i];
    if (next === lang) return;
    setSetting(getDb(), 'lang', next);
    useSession.getState().set({ lang: next });
    if (Platform.OS !== 'web' && I18nManager.isRTL !== (dirOf(next) === 'rtl')) {
      I18nManager.forceRTL(dirOf(next) === 'rtl');
      Updates.reloadAsync();
    }
    // Web: AppProviders' own effect already flips document.dir/lang from the new session.lang.
  }

  function onTheme(i: number) {
    const next = THEME_MODES[i];
    if (next === themeMode) return;
    const theme = next === 'system' ? resolveScheme(Appearance.getColorScheme()) : next;
    setSetting(getDb(), 'themeMode', next);
    useSession.getState().set({ themeMode: next, theme });
  }

  function onDigits(i: number) {
    // The Arabic-Indic option is inert by design — Kompas always uses Western digits/Dutch notation
    // (task-3-brief.md Step 3); it never becomes the selected option, it only explains why.
    if (i === 1) showToast(t('bedragen-en-datums-volgen-altijd-de-nederlandse-', lang));
  }

  return (
    <View testID="screen-settings-language" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('taal-thema', lang)}</Txt>
        <FieldShell label={t('taal', lang)}>
          <Segmented options={[tr('English', lang), tr('Nederlands', lang), tr('العربية', lang)]} value={LANGS.indexOf(lang)} onChange={onLang} />
        </FieldShell>
        <FieldShell label={t('thema', lang)}>
          <Segmented options={[t('licht', lang), t('donker', lang), t('systeem', lang)]} value={THEME_MODES.indexOf(themeMode)} onChange={onTheme} />
        </FieldShell>
        <FieldShell label={t('cijfers', lang)}>
          <Segmented options={['0 1 2 3', '٠ ١ ٢ ٣']} value={0} onChange={onDigits} />
        </FieldShell>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 16 }}>
          {t('bedragen-en-datums-volgen-altijd-de-nederlandse-', lang)}
        </Txt>
      </ScrollView>
    </View>
  );
}
