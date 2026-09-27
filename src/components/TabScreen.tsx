import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { BrandBar } from './BrandBar';
import { ScreenHeader } from './ScreenHeader';
import { useHeaderIcons } from '@/hooks/useHeaderIcons';
import { useTheme } from '@/lib/theme';

// Shared shell for every top-level tab screen (prototype/parts/7-js.html "brand in every header": a
// BrandBar above the screen's own header carries the bell/chat/settings cluster). Sub-screens (pushed
// routes with a `back` header) render ScreenHeader directly. `sky` (kompas-ui-spec.md §4 Sky, Today and its
// states): the screen behind the header is hero-1 (hero-negative-1 when negative), the brand bar turns
// white with glass buttons, the header drops its title, and the scroll sits on paper with the screen's own
// <Sky> drawn first inside it.
export function TabScreen({ testID, title, sync, settings, sky, children }: { testID?: string; title: string; sync?: ReactNode; settings?: boolean; sky?: 'on' | 'negative'; children: ReactNode }) {
  const icons = useHeaderIcons(settings);
  const { color, space } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: sky === 'negative' ? color['hero-negative-1'] : sky ? color['hero-1'] : color.paper }}>
      {/* Today's icon cluster (settings) is static prototype markup with a text space between the buttons;
          the other tabs' bell/chat pair is built without one (BrandBar.tsx). */}
      <BrandBar icons={icons} iconGap={settings ? 4 : 0} light={!!sky} />
      <ScreenHeader title={title} sync={sync} afterBrandBar sky={!!sky} />
      <ScrollView style={sky ? { backgroundColor: color.paper } : undefined} contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {children}
      </ScrollView>
    </View>
  );
}
