import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Platform, TextInput, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { descriptorOf } from '@/integrations/receipts/registry';
import { t, dirOf } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';
import { loginAt, storeConnected } from '@/i18n/compose';
import { webviewLogin } from '@/state/webviewLogin';

// prototype/parts/4-insights-settings.html:190-201 (Screen/WebViewLogin, `no-tabs`). Generic placeholder
// chrome for the mimicked store login form — not brand-specific (the source's descriptor holds the per-store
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
  const d = descriptorOf(source); // an unknown route param shows nothing and goes back

  // Phase 7: a store login in progress (Lidl Plus, Albert Heijn) runs in the real WebView, incognito so no
  // session cookie outlives it (unless the source asks to keepSession: Jumbo's later calls ride on its site's cookies); the app redirect it would open ends the login instead. Demo and web show the
  // prototype's placeholder frame.
  const useRealWebView = Platform.OS !== 'web' && !demo;
  const pending = webviewLogin.current();
  const live = useRealWebView && pending?.sourceId === source && !pending.credentials ? pending : null;
  // Phase 9: a store without a login page (Jumbo) — the frame's own fields are real, outside demo on every platform.
  const form = !demo && pending?.sourceId === source && pending.credentials ? pending : null;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const submit = () => {
    if (!username.trim() || !password) return;
    webviewLogin.resolveCredentials({ username: username.trim(), password });
    router.back();
  };
  const finish = (url: string) => { webviewLogin.resolve(url); router.back(); };
  const close = () => { router.back(); }; // unmounting cancels a login still waiting
  // Leaving the screen in any way (the close button, the system back, the web placeholder) cancels a login that
  // is still waiting, so the source's login() never hangs.
  useEffect(() => () => { if (webviewLogin.current()?.sourceId === source) webviewLogin.reject(new Error('cancelled')); }, [source]);

  useEffect(() => { if (!d) router.back(); }, [d, router]);
  if (!d) return null;
  const store = { name: d.name, ...(d.brand ?? { color: color.brand, fg: color['on-brand'] }) };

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
          accessibilityLabel={t('close', lang)}
          style={{ height: 32, marginStart: -4, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="x" color={color.brand} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />
        </Press>
        <Txt style="meta" textStyle={{ flex: 1 }}>{live ? loginAt(live.title, lang) : loginAt(d.name, lang)}</Txt>
      </View>

      {live ? (
        <WebView
          source={{ uri: live.startUrl }}
          incognito={!live.keepSession}
          sharedCookiesEnabled={!!live.keepSession}
          // Every URL reaches onShouldStartLoadWithRequest: the store's app-scheme redirect (appie://, com.lidlplus.app://)
          // would otherwise go to Linking.openURL before our handler sees it, and the login would never return.
          originWhitelist={['*']}
          style={{ flex: 1 }}
          onShouldStartLoadWithRequest={(req) => {
            if (req.url.startsWith(live.redirectPrefix)) { finish(req.url); return false; }
            return req.url.startsWith('https:'); // never an intent:, file: or other scheme a login page could send us to
          }}
          // A redirect that is an https page rather than an app scheme still ends the login.
          onNavigationStateChange={(nav) => { if (nav.url?.startsWith(live.redirectPrefix)) finish(nav.url); }}
        />
      ) : useRealWebView && !form ? (
        <WebView source={{ uri: d.loginUrl ?? 'about:blank' }} style={{ flex: 1 }} />
      ) : (
        <View style={{ flex: 1, backgroundColor: color.sheet, paddingTop: 40 }}>
          <View style={{ width: '100%', maxWidth: 300, alignSelf: 'center' }}>
            <Txt style="title" weight="700" color={store.color} textStyle={{ marginBottom: 24 }}>{store.name}</Txt>
            {form ? (
              <>
                <TextInput
                  value={username} onChangeText={setUsername} placeholder={t('email-address', lang)} placeholderTextColor={BOX_TEXT}
                  keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="username"
                  style={{ borderWidth: 1, borderColor: BOX_BORDER, borderRadius: 4, padding: 10, marginBottom: 12, color: color.ink, fontSize: 16 }}
                />
                <TextInput
                  value={password} onChangeText={setPassword} placeholder={t('password', lang)} placeholderTextColor={BOX_TEXT}
                  secureTextEntry autoCapitalize="none" autoComplete="password" textContentType="password" onSubmitEditing={submit}
                  style={{ borderWidth: 1, borderColor: BOX_BORDER, borderRadius: 4, padding: 10, marginBottom: 16, color: color.ink, fontSize: 16 }}
                />
              </>
            ) : (
              <>
                <View style={{ borderWidth: 1, borderColor: BOX_BORDER, borderRadius: 4, padding: 10, marginBottom: 12 }}>
                  <Txt color={BOX_TEXT}>{t('email-address', lang)}</Txt>
                </View>
                <View style={{ borderWidth: 1, borderColor: BOX_BORDER, borderRadius: 4, padding: 10, marginBottom: 16 }}>
                  <Txt color={BOX_TEXT}>{t('password', lang)}</Txt>
                </View>
              </>
            )}
            <Press
              onPress={form ? submit : () => { router.back(); showToast(storeConnected(d.name, lang)); }}
              style={{ backgroundColor: store.color, borderRadius: 4, padding: 12, alignItems: 'center' }}
            >
              <Txt weight="600" color={store.fg}>{t('sign-in', lang)}</Txt>
            </Press>
          </View>
        </View>
      )}
    </View>
  );
}
