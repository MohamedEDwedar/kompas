import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts, IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans';
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold } from '@expo-google-fonts/ibm-plex-sans-arabic';
import { Appearance, I18nManager, Platform, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useGlobalSearchParams } from 'expo-router';
import { useEffect, type PropsWithChildren } from 'react';
import { useSession, type Lang, type ThemeMode } from '@/state/session';
import { dirOf } from '@/i18n';
import { useTheme } from '@/lib/theme';
import { log } from '@/lib/log';
import { getDb, useDbReady } from '@/data/db';
import { getSetting } from '@/data/repos/settings';

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: 0 } } });

const oneParam = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Appearance.getColorScheme() / the change-listener payload can be null or 'unspecified' (an OS with no
// preference set); ThemeName only ever means light or dark, so anything else resolves to light.
export const resolveScheme = (s: ReturnType<typeof Appearance.getColorScheme>): 'light' | 'dark' => (s === 'dark' ? 'dark' : 'light');

// D3 task-3: `lang`/`themeMode` persist across launches (Settings → Language, src/data/repos/settings.ts's
// setSetting). Loaded once the current db (real or demo, whichever `useSession.demo` already points at) is
// migrated, and only into whichever of the two a URL param hasn't already pinned — every visual-gate route
// passes `?lang=`, so this never fights the gate; a bare app launch has neither and reads its last choice.
function usePersistedSettings() {
  const params = useGlobalSearchParams();
  const { ready } = useDbReady();
  const set = useSession((s) => s.set);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      const db = getDb();
      const patch: Partial<{ lang: Lang; themeMode: ThemeMode; theme: 'light' | 'dark' }> = {};
      if (!oneParam(params.lang)) {
        const lang = await getSetting<Lang>(db, 'lang');
        if (lang) patch.lang = lang;
      }
      if (!oneParam(params.theme)) {
        const themeMode = await getSetting<ThemeMode>(db, 'themeMode');
        if (themeMode) {
          patch.themeMode = themeMode;
          patch.theme = themeMode === 'system' ? resolveScheme(Appearance.getColorScheme()) : themeMode;
        }
      }
      if (!cancelled && Object.keys(patch).length) set(patch);
    })();
    return () => { cancelled = true; };
  }, [ready, params, set]);
}

export function AppProviders({ children }: PropsWithChildren) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const [loaded, fontError] = useFonts({ IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold, IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold });
  const dir = dirOf(lang);
  usePersistedSettings();
  useEffect(() => {
    if (Platform.OS === 'web') { document.documentElement.dir = dir; document.documentElement.lang = lang; }
    else if (I18nManager.isRTL !== (dir === 'rtl')) { I18nManager.allowRTL(dir === 'rtl'); I18nManager.forceRTL(dir === 'rtl'); }
    // Native needs a reload for the flip to apply; Settings → Language triggers it (D3). Demo/visual runs are web-only.
  }, [dir, lang]);
  useEffect(() => {
    if (fontError) log.error('fonts', String(fontError));
  }, [fontError]);
  // D3 task-3: 'systeem' (themeMode 'system') tracks the OS going forward — the Language screen resolves
  // the CURRENT scheme itself the moment it's picked (the listener only fires on the next OS change).
  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      if (useSession.getState().themeMode === 'system') useSession.getState().set({ theme: resolveScheme(colorScheme) });
    });
    return () => sub.remove();
  }, []);
  if (!loaded && !fontError) return null;
  return (
    <QueryClientProvider client={client}>
      <SafeAreaProvider>
        <Shell dir={dir}>{children}</Shell>
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}

/**
 * The OS draws the status bar, so the app must not draw under it — the prototype's own fake statusbar
 * was dropped from the references for exactly that reason (tools/design-sync/README.md, "References
 * show the app only"), but nothing ever reserved the space on a device, so the brand bar sat behind
 * the clock. Padding comes from the measured inset rather than a constant: in a browser every inset
 * is 0, so the 412x915 references and the whole visual gate are unaffected.
 * Only the top is handled here: a single bottom pad on Shell would double up on (or leave a
 * gap under) whichever bottom-pinned surface is on screen — TabBar, Sheet, Toast and
 * ScanCamera's controls each read insets.bottom themselves and grow into it so their own
 * background/position accounts for it, rather than Shell reserving space no one draws into.
 */
function Shell({ dir, children }: PropsWithChildren<{ dir: 'ltr' | 'rtl' }>) {
  const { color } = useTheme();
  const theme = useSession((s) => s.theme);
  const insets = useSafeAreaInsets();
  // The space above the header is the device's safe-area inset, not padding we chose: on this Pixel 7
  // profile it is 51.8dp because the punch-hole camera sits above the 24dp status bar. Android reports
  // StatusBar.currentHeight as the same value, so there is nothing narrower to use — measured, not
  // assumed. Honouring it is correct; a smaller constant would put the header under the camera.
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: color.paper, direction: dir }}>
      {/* The OS draws the status bar's own clock and icons, and defaults to light ones — invisible on
          Kompas's light paper. `style` names the CONTENT colour, so it is the inverse of the theme:
          dark glyphs on the light theme, light glyphs on the dark one. Renders nothing on web, so the
          visual gate is untouched. */}
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      {children}
    </View>
  );
}
