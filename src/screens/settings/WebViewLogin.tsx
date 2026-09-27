import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { Platform, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { STORE_BRANDS, STORE_LOGIN_URL } from '@/integrations/receipts/storeBrands';
import { t, dirOf } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';
import { loginAt } from '@/i18n/compose';
import { webviewLogin } from '@/state/webviewLogin';

// prototype/parts/4-insights-settings.html:190-201 (Screen/WebViewLogin, `no-tabs`). Generic placeholder
// chrome for the mimicked store login form — not brand-specific (storeBrands.ts holds the per-store
// colours), so these greys live here with the drift-check marker instead.
const BOX_BORDER = '#ccc'; // eslint-disable-line design
const BOX_TEXT = '#888'; // eslint-disable-line design

export function WebViewLogin({ source }: { source: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const { color, space } = useTheme();
  const rtl = dirOf(lang) === 'rtl';
  const store = STORE_BRANDS[source] ?? STORE_BRANDS.jumbo;

  // Phase 7: a store login in progress (Lidl Plus, Albert Heijn) runs in the real WebView, incognito so no
  // session cookie outlives it; the app redirect it would open ends the login instead. Demo and web show the
  // prototype's placeholder frame.
  const useRealWebView = Platform.OS !== 'web' && !demo;
  const pending = webviewLogin.current();
  const live = useRealWebView && pending?.sourceId === source ? pending : null;
  const finish = (url: string) => { webviewLogin.resolve(url); router.back(); };
  const close = () => { router.back(); }; // unmounting cancels a login still waiting
  // Leaving the screen in any way (the close button, the system back, the web placeholder) cancels a login that
  // is still waiting, so the source's login() never hangs.
  useEffect(() => () => { if (webviewLogin.current()?.sourceId === source) webviewLogin.reject(new Error('cancelled')); }, [source]);

  return (
    <View testID="screen-settings-webview" style={{ flex: 1, backgroundColor: color.paper }}>
      <View
        style={{
          flexDirection: 'row', alignItems: 'center', gap: 12,
          paddingTop: 12, paddingHorizontal: space.screen, paddingBottom: 8,
          backgroundColor: color.sheet, borderBottomWidth: 1, borderBottomColor: color.rule,
        }}
      >
        <Press
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel={t('sluiten', lang)}
          style={{ height: 32, marginStart: -4, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="x" color={color.brand} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />
        </Press>
        <Txt style="meta" textStyle={{ flex: 1 }}>{live ? loginAt(live.title, lang) : t('log-in-bij-jumbo-daarna-keer-je-vanzelf-terug', lang)}</Txt>
      </View>

      {live ? (
        <WebView
          source={{ uri: live.startUrl }}
          incognito
          style={{ flex: 1 }}
          onShouldStartLoadWithRequest={(req) => {
            if (!req.url.startsWith(live.redirectPrefix)) return true;
            finish(req.url);
            return false;
          }}
          // A redirect that is an https page rather than an app scheme still ends the login.
          onNavigationStateChange={(nav) => { if (nav.url?.startsWith(live.redirectPrefix)) finish(nav.url); }}
        />
      ) : useRealWebView ? (
        <WebView source={{ uri: STORE_LOGIN_URL[source] ?? 'about:blank' }} style={{ flex: 1 }} />
      ) : (
        <View style={{ flex: 1, backgroundColor: color.sheet, paddingTop: 40 }}>
          <View style={{ width: '100%', maxWidth: 300, alignSelf: 'center' }}>
            <Txt style="title" weight="700" color={store.color} textStyle={{ marginBottom: 24 }}>{store.name}</Txt>
            <View style={{ borderWidth: 1, borderColor: BOX_BORDER, borderRadius: 4, padding: 10, marginBottom: 12 }}>
              <Txt color={BOX_TEXT}>{t('e-mailadres', lang)}</Txt>
            </View>
            <View style={{ borderWidth: 1, borderColor: BOX_BORDER, borderRadius: 4, padding: 10, marginBottom: 16 }}>
              <Txt color={BOX_TEXT}>{t('wachtwoord', lang)}</Txt>
            </View>
            <Press
              onPress={() => { router.back(); showToast(t('jumbo-gekoppeld', lang)); }}
              style={{ backgroundColor: store.color, borderRadius: 4, padding: 12, alignItems: 'center' }}
            >
              <Txt weight="600" color={store.fg}>{t('inloggen', lang)}</Txt>
            </Press>
          </View>
        </View>
      )}
    </View>
  );
}
