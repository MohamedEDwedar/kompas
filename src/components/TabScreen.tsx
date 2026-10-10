import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, SectionList, View, type SectionListProps } from 'react-native';
import { AreaHeader } from './AreaHeader';
import { ScreenHeader } from './ScreenHeader';
import { useTheme } from '@/lib/theme';
import { useIsFabRoot } from '@/navigation/fabRoots';

// Shared shell for every area root (Today, Money, Plan, Agenda, Shopping): the area header (menu, profile, title, Inbox,
// Assistant) above the scroll. A pushed screen that still lives in a tab's frame passes `back` and gets a ScreenHeader
// with a back button and its own title instead. `sky` (kompas-ui-spec.md §4 Sky, Today and its states): the screen behind
// the header is hero-1 (hero-negative-1 when negative), the header turns white with glass buttons, and the scroll sits on
// paper with the screen's own <Sky> drawn first inside it.
// `onRefresh` (Phase 5, Today outside demo): pull to refresh runs a sync.
const END_MARGIN = 600;

interface FrameProps { testID?: string; title: string; sky?: 'on' | 'negative'; back?: { label: string; onPress: () => void } }

function TabFrame({ testID, title, sky, back, children }: FrameProps & { children: ReactNode }) {
  const { color } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: sky === 'negative' ? color['hero-negative-1'] : sky ? color['hero-1'] : color.paper }}>
      {back ? <ScreenHeader back={back} /> : <AreaHeader title={title} light={!!sky} />}
      {children}
    </View>
  );
}

// The last card scrolls clear of the + button on the roots that have it (prototype `.screen .scroll`: --size-fab + 32px).
function useScrollBottom() {
  const { size } = useTheme();
  return useIsFabRoot() ? size.fab + 32 : 24;
}

export function TabScreen({ testID, title, sky, back, children, onRefresh, refreshing = false, onEndReached }: FrameProps & { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; onEndReached?: () => void }) {
  const { color, space } = useTheme();
  const paddingBottom = useScrollBottom();
  return (
    <TabFrame testID={testID} title={title} sky={sky} back={back}>
      <ScrollView
        testID="tab-scroll"
        style={sky ? { backgroundColor: color.paper } : undefined}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom }}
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
export function TabSectionList<T, S>({ testID, title, sky, back, header, onRefresh, refreshing = false, ...list }: FrameProps & { header?: ReactNode; onRefresh?: () => void; refreshing?: boolean } & Omit<SectionListProps<T, S>, 'ListHeaderComponent' | 'contentContainerStyle' | 'refreshControl'>) {
  const { color, space } = useTheme();
  const paddingBottom = useScrollBottom();
  return (
    <TabFrame testID={testID} title={title} sky={sky} back={back}>
      <SectionList<T, S>
        testID="tab-scroll"
        style={sky ? { backgroundColor: color.paper } : undefined}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom }}
        ListHeaderComponent={header ? <>{header}</> : undefined}
        stickySectionHeadersEnabled={false}
        onEndReachedThreshold={1}
        refreshControl={onRefresh ? <RefreshControl testID="tab-refresh" refreshing={refreshing} onRefresh={onRefresh} tintColor={color.brand} colors={[color.brand]} /> : undefined}
        {...list}
      />
    </TabFrame>
  );
}
