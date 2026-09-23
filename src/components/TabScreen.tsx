import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { BrandBar } from './BrandBar';
import { ScreenHeader } from './ScreenHeader';
import { useHeaderIcons } from '@/hooks/useHeaderIcons';
import { useTheme } from '@/lib/theme';

// Shared shell for every top-level tab screen (prototype/parts/7-js.html "brand in every header": a
// BrandBar sits above the screen's own header and carries the bell/chat/settings icon cluster). Today
// used to render its own BrandBar + ScreenHeader + ScrollView inline; Transactions is the second tab
// screen to need the exact same shell, so it's hoisted here instead of copied. Sub-screens (pushed
// routes, with a `back` header) don't use this — they render ScreenHeader directly with no BrandBar.
export function TabScreen({ testID, title, sync, settings, children }: { testID?: string; title: string; sync?: ReactNode; settings?: boolean; children: ReactNode }) {
  const icons = useHeaderIcons(settings);
  const { color, space } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: color.paper }}>
      {/* Today's icon cluster (settings) is static prototype markup with a text space between the buttons;
          the other tabs' bell/chat pair is built without one (BrandBar.tsx). */}
      <BrandBar icons={icons} iconGap={settings ? 4 : 0} />
      <ScreenHeader title={title} sync={sync} afterBrandBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {children}
      </ScrollView>
    </View>
  );
}
