import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Dimensions, Easing, Keyboard, Platform, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useDur } from '@/lib/motion';
import { t } from '@/i18n';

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
  const { color, radius, space, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const [sticky, setSticky] = useState<ReactNode>(null);
  const slideMs = useDur('sheet');
  const progress = useRef(new Animated.Value(instant ? 1 : 0)).current;
  useEffect(() => {
    // instant: the visual-gate capture (`?sheet=` in app/_layout.tsx) opens a sheet with no entrance
    // animation, so the screenshot never lands mid-slide.
    if (instant) return;
    const anim = Animated.timing(progress, { toValue: 1, duration: slideMs, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [progress, instant, slideMs]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [SLIDE_DISTANCE, 0] });
  const lift = useKeyboardLift();
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} onLayout={lift.onLayout}>
      <Press
        testID="sheet-scrim"
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('sluiten')}
        style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: color.scrim }}
      />
      {/* The panel's box ends at the keyboard's top edge while a keyboard is up, sliding there with the
          keyboard (iOS: its own duration; Android: dur.sheet), so a sheet's fields and sticky actions stay
          visible above it; 88% max-height then applies to what's left. 0 on web and whenever no keyboard
          is up, so nothing else changes. */}
      <Animated.View testID="sheet-keyboard-box" pointerEvents="box-none" style={{ position: 'absolute', top: 0, start: 0, end: 0, bottom: lift.bottom }}>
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
            // With the keyboard up the gesture area is under the keyboard, so only space.sheet remains.
            paddingBottom: space.sheet + (lift.up ? 0 : insets.bottom),
            transform: [{ translateY }],
            // 1-head.html:295 `.sheet{box-shadow:var(--shadow-sheet)}` — the generated shadow.sheet token.
            ...boxShadow(shadow.sheet),
          }}
        >
          <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: color.rule, alignSelf: 'center', marginBottom: 12 }} />
          <StickyCtx.Provider value={setSticky}>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          </StickyCtx.Provider>
          {sticky && <View style={{ paddingTop: 16 }}>{sticky}</View>}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

// How far the keyboard overlaps this full-screen overlay, from the bottom: the overlay's bottom edge
// (onLayout y + height; its parent, Shell, starts at the window's top) minus the keyboard's top edge
// (endCoordinates.screenY). The same geometry as KeyboardAvoidingView's `padding`, applied to an
// absolutely positioned panel that KeyboardAvoidingView's padding can't move. Android runs edge-to-edge
// (android/gradle.properties edgeToEdgeEnabled), so the window no longer resizes for the keyboard; if a
// window ever does resize, the overlay shrinks with it and the overlap is 0 — no double lift.
function useKeyboardLift() {
  const [frameBottom, setFrameBottom] = useState(0);
  const [kb, setKb] = useState<{ top: number | null; duration: number }>({ top: null, duration: 0 });
  const sheetMs = useDur('sheet');
  const bottom = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // iOS has will-events carrying the keyboard's own animation duration, plus a frame-change event for a
    // keyboard that resizes while open (the predictive bar); Android only has did-events, fired once the
    // keyboard is already up and with no duration — there the panel slides over dur.sheet instead of jumping.
    const ios = Platform.OS === 'ios';
    const subs = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb({ top: e.endCoordinates.screenY, duration: e.duration || 0 })),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => setKb({ top: null, duration: e?.duration || 0 })),
      ...(ios ? [Keyboard.addListener('keyboardWillChangeFrame', (e) => setKb((k) => (k.top == null ? k : { top: e.endCoordinates.screenY, duration: e.duration || 0 })))] : []),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  const target = kb.top == null ? 0 : Math.max(0, frameBottom - kb.top);
  const shown = useRef(0); // animate a real change only (no 0 -> 0 run on mount)
  useEffect(() => {
    if (shown.current === target) return;
    shown.current = target;
    const anim = Animated.timing(bottom, { toValue: target, duration: kb.duration || sheetMs, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    anim.start();
    return () => anim.stop();
  }, [bottom, target, kb.duration, sheetMs]);
  return {
    bottom,
    up: target > 0,
    onLayout: (e: LayoutChangeEvent) => setFrameBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height),
  };
}
