import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts, IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans';
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold } from '@expo-google-fonts/ibm-plex-sans-arabic';
import { I18nManager, Platform, View } from 'react-native';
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
      <View style={{ flex: 1, backgroundColor: color.paper, direction: dir }}>{children}</View>
    </QueryClientProvider>
  );
}
