import type { ReactNode } from 'react';
import { SafeAreaProvider, type EdgeInsets } from 'react-native-safe-area-context';

// Components that read useSafeAreaInsets() (Shell, TabBar, Sheet, Toast, ScanCamera) need a real
// SafeAreaProvider in tests — AppProviders isn't mounted there. initialMetrics makes it render
// synchronously at the reference size (412x915); insets default to zero (a browser, no gesture bar).
export function withSafeArea(ui: ReactNode, insets: Partial<EdgeInsets> = {}) {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 412, height: 915 }, insets: { top: 0, left: 0, right: 0, bottom: 0, ...insets } }}>
      {ui}
    </SafeAreaProvider>
  );
}
