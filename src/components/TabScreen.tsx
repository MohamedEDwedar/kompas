import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, SectionList, View, type SectionListProps } from 'react-native';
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
// `onRefresh` (Phase 5, Today outside demo): pull to refresh runs a sync.
const END_MARGIN = 600;

interface FrameProps { testID?: string; title: string; sync?: ReactNode; settings?: boolean; sky?: 'on' | 'negative' }

function TabFrame({ testID, title, sync, settings, sky, children }: FrameProps & { children: ReactNode }) {
  const icons = useHeaderIcons(settings);
  const { color } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: sky === 'negative' ? color['hero-negative-1'] : sky ? color['hero-1'] : color.paper }}>
      {/* Today's icon cluster (settings) is static prototype markup with a text space between the buttons;
          the other tabs' bell/chat pair is built without one (BrandBar.tsx). */}
      <BrandBar icons={icons} iconGap={settings ? 4 : 0} light={!!sky} />
      {/* Every tab root (Today, Transactions, Plan, Insights and their states) has the side navigation's menu button. */}
      <ScreenHeader title={title} sync={sync} afterBrandBar sky={!!sky} menu />
      {children}
    </View>
  );
}

export function TabScreen({ testID, title, sync, settings, sky, children, onRefresh, refreshing = false, onEndReached }: FrameProps & { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; onEndReached?: () => void }) {
  const { color, space } = useTheme();
  return (
    <TabFrame testID={testID} title={title} sync={sync} settings={settings} sky={sky}>
      <ScrollView
        testID="tab-scroll"
        style={sky ? { backgroundColor: color.paper } : undefined}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}
        // Phase 9: a long list asks for its next slice when the scroll nears the end.
        onScroll={onEndReached ? ({ nativeEvent: e }) => { if (e.layoutMeasurement.height + e.contentOffset.y >= e.contentSize.height - END_MARGIN) onEndReached(); } : undefined}
        scrollEventThrottle={onEndReached ? 200 : undefined}
        refreshControl={onRefresh ? <RefreshControl testID="tab-refresh" refreshing={refreshing} onRefresh={onRefresh} tintColor={color.brand} colors={[color.brand]} /> : undefined}
      >
        {children}
      </ScrollView>
    </TabFrame>
  );
}

/**
 * Performance A: the list-aware TabScreen. The SectionList is the scroll container (virtualised: only the rows near
 * the screen are mounted) and everything above the rows — search, chips, cards — goes in `header`, rendered as the
 * list's ListHeaderComponent with the same padding the ScrollView variant gives its children.
 */
export function TabSectionList<T, S>({ testID, title, sync, settings, sky, header, onRefresh, refreshing = false, ...list }: FrameProps & { header?: ReactNode; onRefresh?: () => void; refreshing?: boolean } & Omit<SectionListProps<T, S>, 'ListHeaderComponent' | 'contentContainerStyle' | 'refreshControl'>) {
  const { color, space } = useTheme();
  return (
    <TabFrame testID={testID} title={title} sync={sync} settings={settings} sky={sky}>
      <SectionList<T, S>
        testID="tab-scroll"
        style={sky ? { backgroundColor: color.paper } : undefined}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}
        ListHeaderComponent={header ? <>{header}</> : undefined}
        stickySectionHeadersEnabled={false}
        onEndReachedThreshold={1}
        refreshControl={onRefresh ? <RefreshControl testID="tab-refresh" refreshing={refreshing} onRefresh={onRefresh} tintColor={color.brand} colors={[color.brand]} /> : undefined}
        {...list}
      />
    </TabFrame>
  );
}
