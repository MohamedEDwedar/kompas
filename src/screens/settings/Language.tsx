import { useRouter } from 'expo-router';
import { Appearance, I18nManager, Platform, ScrollView, View } from 'react-native';
import * as Updates from 'expo-updates';
import { ScreenHeader } from '@/components/ScreenHeader';
import { resolveScheme } from '@/components/AppProviders';
import { Txt } from '@/components/primitives/Txt';
import type { ReactNode } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { LtrText } from '@/components/primitives/LtrText';
import { Press } from '@/components/primitives/Pressable';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { Icon } from '@/components/Icon';
import { fontFamily, useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';
import { useSession, type Digits, type Lang, type ThemeMode } from '@/state/session';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { t, dirOf } from '@/i18n';
import { formatCents } from '@/lib/money';
import { resolveDigits } from '@/lib/format';

const THEME_MODES: ThemeMode[] = ['light', 'dark', 'system'];
const THEME_LABEL: Record<ThemeMode, string> = { light: 'light', dark: 'dark', system: 'system' };
// Each language in its own name (never translated, like a brand), with its name in the current language under it.
const LANG_ROWS: { lang: Lang; native: string; nameId: string }[] = [
  { lang: 'nl', native: 'Nederlands', nameId: 'dutch' },
  { lang: 'en', native: 'English', nameId: 'english' },
  { lang: 'ar', native: 'العربية', nameId: 'arabic' },
];
// Digit shapes and a sample amount in Arabic's own notation with those digits: figures, not prose (AGENTS.md §3).
const DIGIT_ROWS: { digits: Digits; sample: string; amount: string }[] = [
  { digits: 'latn', sample: '0 1 2 3', amount: formatCents(123456, { lang: 'ar', digits: 'latn' }) },
  { digits: 'arab', sample: '٠ ١ ٢ ٣', amount: formatCents(123456, { lang: 'ar', digits: 'arab' }) },
];

// prototype/parts/4c-extra-screens.html Screen/SettingsLanguage (redesigned 27 Sep 2026) — "this one is real"
// (task-3-brief.md Step 3): language and theme actually change the running app, persisted to the
// `settings` table (setSetting) so a relaunch keeps the choice (AppProviders' usePersistedSettings).
export function Language() {
  const router = useRouter();
  const session = useSession();
  const { lang, themeMode } = session;
  const { color, space } = useTheme();

  function onLang(next: Lang) {
    if (next === lang) return;
    setSetting(getDb(), 'lang', next);
    useSession.getState().set({ lang: next });
    if (Platform.OS !== 'web' && I18nManager.isRTL !== (dirOf(next) === 'rtl')) {
      I18nManager.forceRTL(dirOf(next) === 'rtl');
      Updates.reloadAsync();
    }
    // Web: AppProviders' own effect already flips document.dir/lang from the new session.lang.
  }

  function onTheme(next: ThemeMode) {
    if (next === themeMode) return;
    const theme = next === 'system' ? resolveScheme(Appearance.getColorScheme()) : next;
    setSetting(getDb(), 'themeMode', next);
    useSession.getState().set({ themeMode: next, theme });
  }

  // The row shown ticked is the digits in use: Arabic-Indic until the owner picks (the 'auto' default, src/state/session.ts).
  // A pick is stored only when it changes what is shown, so a stored value is always a choice the owner made.
  const shownDigits = resolveDigits('ar', session.digits);
  function onDigits(next: Digits) {
    if (next === shownDigits) return;
    setSetting(getDb(), 'digits', next);
    useSession.getState().set({ digits: next });
  }

  return (
    <View testID="screen-settings-language" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('language-theme', lang)}</Txt>
        <SectionHeader title={t('language', lang)} />
        <List card>
          {LANG_ROWS.map((r) => (
            <PickRow key={r.lang} testID={`lang-${r.lang}`} selected={r.lang === lang} onPress={() => onLang(r.lang)}
              title={<Txt weight="500" color={r.lang === lang ? color.brand : color.ink} textStyle={{ fontSize: 16, lineHeight: 22, fontFamily: fontFamily(r.lang, '500'), writingDirection: dirOf(lang), direction: dirOf(lang), textAlign: 'auto' }}>{r.native}</Txt>}
              sub={r.lang === lang ? undefined : t(r.nameId, lang)} />
          ))}
        </List>
        <SectionHeader title={t('theme', lang)} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {THEME_MODES.map((m) => (
            <ThemePick key={m} mode={m} label={t(THEME_LABEL[m], lang)} selected={m === themeMode} onPress={() => onTheme(m)} />
          ))}
        </View>
        {/* The digits choice is Arabic's own (owner, 27 Sep 2026): Western or Arabic-Indic for every number shown. */}
        {lang === 'ar' && (
          <>
            <SectionHeader title={t('digits', lang)} />
            <List card>
              {DIGIT_ROWS.map((d) => (
                <PickRow key={d.digits} testID={`digits-${d.digits}`} selected={shownDigits === d.digits} onPress={() => onDigits(d.digits)}
                  title={<LtrText weight="500" color={shownDigits === d.digits ? color.brand : color.ink} textStyle={{ fontSize: 16, lineHeight: 22, alignSelf: 'flex-start' }}>{d.sample}</LtrText>}
                  sub={d.amount} ltrSub />
              ))}
            </List>
          </>
        )}
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 20, marginHorizontal: 4 }}>
          {t('amounts-and-dates-follow-the-language-you-choose', lang)}
        </Txt>
      </ScrollView>
    </View>
  );
}

// A card row with a tick on the chosen option (`.lang-list .row`).
function PickRow({ title, sub, selected, onPress, testID, ltrSub }: { title: ReactNode; sub?: string; selected: boolean; onPress: () => void; testID: string; ltrSub?: boolean }) {
  const { color, size } = useTheme();
  return (
    <Press testID={testID} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size.row, paddingVertical: 10, width: '100%' }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {title}
        {!!sub && (ltrSub ? <LtrText style="meta" color={color['ink-2']} textStyle={{ marginTop: 2, alignSelf: 'flex-start' }}>{sub}</LtrText> : <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</Txt>)}
      </View>
      <View style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>{selected && <Icon name="check" size={20} color={color.brand} strokeWidth={2.5} />}</View>
    </Press>
  );
}

// `.theme-pick`: a small preview of the theme — its own sky, paper and cards — so the choice is seen, not read.
function ThemePick({ mode, label, selected, onPress }: { mode: ThemeMode; label: string; selected: boolean; onPress: () => void }) {
  const { color, radius, shadow } = useTheme();
  return (
    <Press testID={`theme-${mode}`} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} style={[{ flex: 1, alignItems: 'center', gap: 10, paddingTop: 10, paddingHorizontal: 10, paddingBottom: 12, borderRadius: radius.card, backgroundColor: color.sheet, borderWidth: 2, borderColor: selected ? color.brand : 'transparent' }, boxShadow(shadow.card)]}>
      <View style={{ width: '100%', height: 96, borderRadius: 12, overflow: 'hidden', flexDirection: 'row' }}>
        {mode === 'system' ? <><Preview theme="light" /><Preview theme="dark" /></> : <Preview theme={mode} />}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: selected ? color.brand : color['ink-3'], alignItems: 'center', justifyContent: 'center' }}>
          {selected && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.brand }} />}
        </View>
        <Txt weight="500" textStyle={{ fontSize: 14, lineHeight: 20 }}>{label}</Txt>
      </View>
    </Press>
  );
}

function Preview({ theme }: { theme: 'light' | 'dark' }) {
  const p = palette[theme];
  return (
    <View style={{ flex: 1, backgroundColor: p.paper, gap: 6, paddingBottom: 8 }}>
      <LinearGradient colors={[p['hero-1'], p['hero-2']]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 36, marginBottom: 2 }} />
      <View style={{ height: 14, borderRadius: 5, backgroundColor: p.sheet, marginHorizontal: 8 }} />
      <View style={{ height: 14, borderRadius: 5, backgroundColor: p.sheet, marginHorizontal: 8, width: '55%' }} />
    </View>
  );
}
