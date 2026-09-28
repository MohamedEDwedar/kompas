import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts, Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold } from '@expo-google-fonts/manrope';
import { Fraunces_400Regular, Fraunces_500Medium, Fraunces_600SemiBold, Fraunces_700Bold } from '@expo-google-fonts/fraunces';
import { NotoSansArabic_400Regular, NotoSansArabic_500Medium, NotoSansArabic_600SemiBold, NotoSansArabic_700Bold } from '@expo-google-fonts/noto-sans-arabic';
import { NotoNaskhArabic_400Regular, NotoNaskhArabic_500Medium, NotoNaskhArabic_600SemiBold, NotoNaskhArabic_700Bold } from '@expo-google-fonts/noto-naskh-arabic';
import { Appearance, I18nManager, Platform, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { useEffect, type PropsWithChildren } from 'react';
import { useSession, isScanCameraState, type Digits, type Lang, type ThemeMode } from '@/state/session';
import { useScanFlow, isLiveScanFrame } from '@/state/scanFlow';
import { dirOf } from '@/i18n';
import { useTheme, DIM_35 } from '@/lib/theme';
import { log } from '@/lib/log';
import { installLogFile } from '@/lib/logStore';
import { getDb, useDbReady } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { refreshFormatted } from '@/lib/queryMeta';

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
      const patch: Partial<{ lang: Lang; themeMode: ThemeMode; theme: 'light' | 'dark'; digits: Digits }> = {};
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
      // The owner's digits choice (Arabic's own); no stored choice leaves the 'auto' default (src/state/session.ts).
      const digits = await getSetting<Digits>(db, 'digits');
      if (digits === 'arab' || digits === 'latn') patch.digits = digits;
      if (!cancelled && Object.keys(patch).length) set(patch);
    })();
    return () => { cancelled = true; };
  }, [ready, params, set]);
}

export function AppProviders({ children }: PropsWithChildren) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const [loaded, fontError] = useFonts({
    // theme/tokens.ts `font` (kompas-ui-spec.md §2.2): Manrope UI, Fraunces display, Noto Sans / Noto Naskh Arabic.
    // Keys are the asset names lib/theme.ts fontFamily() builds from those family names.
    Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold,
    Fraunces_400Regular, Fraunces_500Medium, Fraunces_600SemiBold, Fraunces_700Bold,
    NotoSansArabic_400Regular, NotoSansArabic_500Medium, NotoSansArabic_600SemiBold, NotoSansArabic_700Bold,
    NotoNaskhArabic_400Regular, NotoNaskhArabic_500Medium, NotoNaskhArabic_600SemiBold, NotoNaskhArabic_700Bold,
  });
  const dir = dirOf(lang);
  // Every log line also goes to the rolling file on the phone (src/lib/logStore.ts; a no-op on web).
  useEffect(() => installLogFile(), []);
  usePersistedSettings();
  // The models the queries build carry their numbers formatted in the owner's digits (src/lib/format.ts): a new digits
  // choice (Settings → Language & theme) rebuilds those (meta FORMATTED), so every screen still mounted shows the new digits;
  // model-worded prose is not asked again, and raw-data queries stay as they are (review M2, src/lib/queryMeta.ts).
  useEffect(() => useSession.subscribe((s, prev) => { if (s.digits !== prev.digits) void refreshFormatted(client); }), []);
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
 *
 * scan-camera (task-12f) is the one screen that must be full-bleed dark under the status bar instead
 * of padded paper. A ScanCamera-local fix — extending its own background up into this reserved strip —
 * doesn't work on native: react-native-screens clips each tab's scene view to its own bounds (confirmed
 * on-device, pixel-sampled). Shell owns the padding, so Shell has to paint that strip itself, and
 * `paddingTop` stays as-is rather than being skipped: zeroing it once dragged the screen's own Close (X)
 * button up into the status-bar/punch-hole touch-exclusion zone on this Pixel 7 profile and it stopped
 * taking taps (confirmed on-device — the hardware back button still worked, isolating it to that
 * button's position, not app logic). Recolouring `backgroundColor` alone gives the same full-bleed look
 * with zero layout shift. `color.camera` alone isn't enough either: ScanCamera's own top region sits
 * under its DIM_35 overlay (35% black, '@/lib/theme'), so the strip composites the same DIM_35 over
 * `color.camera` rather than showing the raw, undimmed token — otherwise the seam between Shell's strip
 * and the screen below it is visible (confirmed on-device, pixel-sampled: raw camera read (11,15,23),
 * the reference and the screen's own dimmed region both read close to (7,9,15)). Driving this off the
 * route+session (`isScanCameraState`, '@/state/session' — the same check app/(tabs)/scan/index.tsx uses
 * to pick a screen) rather than anything ScanCamera mounts or unmounts also sidesteps expo-router's Tabs
 * never unmounting a blurred tab screen — Shell re-renders on every navigation regardless of what stays
 * mounted underneath.
 */
export function Shell({ dir, children }: PropsWithChildren<{ dir: 'ltr' | 'rtl' }>) {
  const { color } = useTheme();
  const theme = useSession((s) => s.theme);
  const scanState = useSession((s) => s.state);
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const demo = useSession((s) => s.demo);
  const scanPhase = useScanFlow((s) => s.phase);
  const cameraFullBleed = pathname === '/scan' && isScanCameraState(scanState) && !(!demo && isLiveScanFrame(scanPhase));
  // The space above the header is the device's safe-area inset, not padding we chose: on this Pixel 7
  // profile it is 51.8dp because the punch-hole camera sits above the 24dp status bar. Android reports
  // StatusBar.currentHeight as the same value, so there is nothing narrower to use — measured, not
  // assumed. Honouring it is correct; a smaller constant would put the header under the camera.
  return (
    // `dir` (web only) gives react-native-web the writing direction for logical styles: without it every
    // `start`/`marginStart`/`paddingStart` below resolved as LTR in Arabic, since RN-web localises them from
    // its locale context, not from CSS `direction` (found via PaceRuler's tick, final review #5). Native
    // reads I18nManager instead.
    <View testID="shell" {...(Platform.OS === 'web' && { dir })} style={{ flex: 1, paddingTop: insets.top, backgroundColor: cameraFullBleed ? color.camera : color.paper, direction: dir }}>
      {cameraFullBleed && (
        <View testID="shell-camera-dim" pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: DIM_35 }} />
      )}
      {/* The OS draws the status bar's own clock and icons, and defaults to light ones — invisible on
          Kompas's light paper. `style` names the CONTENT colour, so it is the inverse of the theme:
          dark glyphs on the light theme, light glyphs on the dark one — except on scan-camera, which is
          always dark regardless of theme (the reference has no light variant) so its glyphs are always
          light. Renders nothing on web, so the visual gate is untouched. */}
      <StatusBar style={cameraFullBleed ? 'light' : theme === 'dark' ? 'light' : 'dark'} />
      {children}
    </View>
  );
}
