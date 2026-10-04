import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { bridgeRegistry } from '@/integrations/receipts/jumbo/bridge';

// A 1x1 invisible WebView on www.jumbo.com, mounted once at the app root (native only). It must stay rendered
// (a detached WebView is suspended by the OS), so it is hidden with opacity, not display:none.
export function JumboBridge() {
  const ref = useRef<WebView>(null);
  const native = Platform.OS !== 'web';
  useEffect(() => {
    if (!native) return;
    bridgeRegistry.attach({ run: (js) => ref.current?.injectJavaScript(js) });
    return () => bridgeRegistry.detach();
  }, [native]);
  if (!native) return null;
  return (
    // react-native-webview wraps the WebView in a `flex: 1` container that `style` does not reach, so the
    // wrapper and containerStyle both pin it to 1x1 (otherwise it takes half of the root layout).
    <View testID="jumbo-bridge" pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}>
      <WebView
        ref={ref}
        source={{ uri: 'https://www.jumbo.com/' }}
        sharedCookiesEnabled
        incognito={false}
        onLoadEnd={() => bridgeRegistry.loadEnd()}
        onMessage={(e) => bridgeRegistry.message(e.nativeEvent.data)}
        containerStyle={{ flex: 0, width: 1, height: 1 }}
        style={{ width: 1, height: 1 }}
      />
    </View>
  );
}
