import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Dimensions, Easing, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Press } from './primitives/Pressable';
import { useTheme, tint } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';
import { t } from '@/i18n';

const SLIDE_MS = 220; // dur.sheet fallback: theme/tokens.ts exports no durations yet
const SLIDE_DISTANCE = Dimensions.get('window').height;

const StickyCtx = createContext<(node: ReactNode) => void>(() => {});
// Every prototype sheet has a `.sticky` action bar (prototype/parts/5-sheets.html, 5b-extra-sheets.html);
// rather than OverlayHost wiring that per sheet id, a sheet's own content registers it here and Sheet
// renders it fixed below the scrolling body (task-8-brief.md's sheets all call this once, at their end).
export function useSheetSticky(node: ReactNode) {
  const setSticky = useContext(StickyCtx);
  useEffect(() => {
    setSticky(node);
    return () => setSticky(null);
  }, [node, setSticky]);
}

export function Sheet({ children, onClose, instant }: { children: ReactNode; onClose: () => void; instant?: boolean }) {
  const { color, radius, space } = useTheme();
  const insets = useSafeAreaInsets();
  const [sticky, setSticky] = useState<ReactNode>(null);
  const progress = useRef(new Animated.Value(instant ? 1 : 0)).current;
  useEffect(() => {
    // instant: the visual-gate capture (`?sheet=` in app/_layout.tsx) opens a sheet with no entrance
    // animation, so the screenshot never lands mid-slide.
    if (instant) return;
    const anim = Animated.timing(progress, { toValue: 1, duration: SLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [progress, instant]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [SLIDE_DISTANCE, 0] });
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }}>
      <Press
        testID="sheet-scrim"
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('sluiten')}
        style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: color.scrim }}
      />
      <Animated.View
        testID="sheet-panel"
        accessibilityViewIsModal
        style={{
          position: 'absolute', start: 0, end: 0, bottom: 0, maxHeight: '88%',
          backgroundColor: color.sheet,
          borderTopStartRadius: radius.sheet, borderTopEndRadius: radius.sheet,
          paddingTop: 8, paddingHorizontal: space.sheet,
          // The sheet's own background must extend under the gesture handle / nav bar rather
          // than leaving the last inset.bottom px of the save row for the OS to draw over —
          // zero on web, so the reference screenshots (taken at inset 0) are unaffected.
          paddingBottom: space.sheet + insets.bottom,
          transform: [{ translateY }],
          // 1-head.html:295 `.sheet` box-shadow: 0 -12px 40px in the light ink colour (20/28/51) at 18 %,
          // the same literal in both themes (the dark block does not restyle .sheet).
          ...boxShadow([{ x: 0, y: -12, blur: 40, spread: 0, color: tint(palette.light.ink, 0.18) }]),
        }}
      >
        <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: color.rule, alignSelf: 'center', marginBottom: 12 }} />
        <StickyCtx.Provider value={setSticky}>
          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>{children}</ScrollView>
        </StickyCtx.Provider>
        {sticky && <View style={{ paddingTop: 16 }}>{sticky}</View>}
      </Animated.View>
    </View>
  );
}
