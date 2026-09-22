import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts, IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans';
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold } from '@expo-google-fonts/ibm-plex-sans-arabic';
import { I18nManager, Platform, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { usePathname } from 'expo-router';
import { useEffect, type PropsWithChildren } from 'react';
import { useSession } from '@/state/session';
import { dirOf } from '@/i18n';
import { useTheme } from '@/lib/theme';
import { log } from '@/lib/log';

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: 0 } } });

export function AppProviders({ children }: PropsWithChildren) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const [loaded, fontError] = useFonts({ IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold, IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold });
  const dir = dirOf(lang);
  useEffect(() => {
    if (Platform.OS === 'web') { document.documentElement.dir = dir; document.documentElement.lang = lang; }
    else if (I18nManager.isRTL !== (dir === 'rtl')) { I18nManager.allowRTL(dir === 'rtl'); I18nManager.forceRTL(dir === 'rtl'); }
    // Native needs a reload for the flip to apply; Settings → Language triggers it (D3). Demo/visual runs are web-only.
  }, [dir, lang]);
  useEffect(() => {
    if (fontError) log.error('fonts', String(fontError));
  }, [fontError]);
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
 * on-device: the strip stayed paper-coloured, pixel-sampled, even with a negative-top absolutely
 * positioned band). Shell owns the padding, so Shell has to paint that strip itself.
 *
 * `paddingTop` itself is NOT skipped, only recoloured: an earlier attempt set `paddingTop: 0` on
 * scan-camera so the screen's own content filled the reserved strip, but that also drags the screen's
 * whole layout up by the same amount — including its Close (X) button, whose `top: 12` then lands
 * inside the same top strip as the OS status bar / punch-hole camera, a zone Android excludes from
 * normal touch delivery on this Pixel 7 profile (confirmed on-device: the button stopped responding to
 * taps there, while the hardware back button — going through the OS, not that button — still worked,
 * proving the JS/nav side was fine and the button's new position was the problem). Keeping `paddingTop`
 * as-is leaves every control exactly where it always was; only this View's own `backgroundColor` (which
 * paints the whole View, padding included) needs to switch to `color.camera` for the strip to read as
 * full-bleed dark — ScanCamera's own root already paints the same colour immediately below it, so the
 * seam is invisible. Driving this off the route+session (rather than anything ScanCamera mounts or
 * unmounts) also sidesteps expo-router's Tabs never unmounting a blurred tab screen — Shell re-renders
 * on every navigation regardless of what stays mounted underneath. `/scan` also serves the
 * processing/failed states (app/(tabs)/scan/index.tsx), which are normal light screens, so both the
 * route AND session.state must say "camera" before Shell recolours the strip.
 */
export function Shell({ dir, children }: PropsWithChildren<{ dir: 'ltr' | 'rtl' }>) {
  const { color } = useTheme();
  const theme = useSession((s) => s.theme);
  const scanState = useSession((s) => s.state);
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const cameraFullBleed = pathname === '/scan' && scanState !== 'processing' && scanState !== 'failed';
  // The space above the header is the device's safe-area inset, not padding we chose: on this Pixel 7
  // profile it is 51.8dp because the punch-hole camera sits above the 24dp status bar. Android reports
  // StatusBar.currentHeight as the same value, so there is nothing narrower to use — measured, not
  // assumed. Honouring it is correct; a smaller constant would put the header under the camera.
  return (
    <View testID="shell" style={{ flex: 1, paddingTop: insets.top, backgroundColor: cameraFullBleed ? color.camera : color.paper, direction: dir }}>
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
