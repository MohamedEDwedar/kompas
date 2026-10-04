import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { secretStore } from '@/integrations/secrets/registry';
import { secretKey } from '@/integrations/secrets/keys';
import { HOME_URL as JUMBO_BRIDGE_URL, bridgeDemand, bridgeRegistry } from './bridge';

// A 1x1 invisible WebView on the store's site, mounted once at the app root (native only). It must stay rendered
// (a detached WebView is suspended by the OS), so it is hidden with opacity, not display:none.
// Only a page on www.jumbo.com may answer the bridge (a redirect to another site must not feed it replies).
// RN's URL has no origin, so the origin is read with a regex.
const fromJumbo = (url?: string) => /^https:\/\/www\.jumbo\.com(\/|\?|#|$)/.test(url ?? '');

export function JumboHost() {
  const ref = useRef<WebView>(null);
  const native = Platform.OS !== 'web';
  const [on, setOn] = useState(bridgeDemand.isWanted());
  useEffect(() => {
    if (!native) return;
    const off = bridgeDemand.subscribe(() => setOn(true));
    // A signed-in owner (the marker) gets the session warm at launch; anyone else sends nothing to Jumbo.
    secretStore().get(secretKey.storeMarker('jumbo')).then((m) => { if (m) bridgeDemand.want(); }).catch(() => undefined);
    return off;
  }, [native]);
  useEffect(() => {
    if (!native || !on) return;
    bridgeRegistry.attach({ run: (js) => ref.current?.injectJavaScript(js) });
    return () => bridgeRegistry.detach();
  }, [native, on]);
  if (!native || !on) return null;
  return (
    // react-native-webview wraps the WebView in a `flex: 1` container that `style` does not reach, so the
    // wrapper and containerStyle both pin it to 1x1 (otherwise it takes half of the root layout).
    <View testID="jumbo-bridge" pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}>
      <WebView
        ref={ref}
        source={{ uri: JUMBO_BRIDGE_URL }}
        originWhitelist={['https://www.jumbo.com']}
        sharedCookiesEnabled
        incognito={false}
        onLoadEnd={() => bridgeRegistry.loadEnd()}
        onMessage={(e) => { if (fromJumbo(e.nativeEvent.url)) bridgeRegistry.message(e.nativeEvent.data); }}
        containerStyle={{ flex: 0, width: 1, height: 1 }}
        style={{ width: 1, height: 1 }}
      />
    </View>
  );
}
