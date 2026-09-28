import { useCallback, useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Press } from './primitives/Pressable';
import { Menu } from './sheets/Menu';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useDur } from '@/lib/motion';
import { a11yFocus } from '@/lib/a11yFocus';
import { dirOf, t } from '@/i18n';
import { useSession } from '@/state/session';

const SLIDE_DISTANCE = Dimensions.get('window').width;

// The side navigation's frame (spec 2026-09-27 §2; prototype/parts/1-head.html `#sheets .sheet.drawer`): the sheet
// scrim, and a panel from the start edge — left in NL/EN, right in AR (`start: 0`; the slide's direction flips with
// it) — min(300px, 84%) wide, full height, the sheet surface and shadow, rounded on its end corners only, sliding
// in over dur.sheet. OverlayHost draws the overlay store's 'menu' sheet here instead of the bottom Sheet. It is a
// modal region: a screen reader lands on its first row (once the open groups are known), and on the menu button again when it closes without
// leaving the screen. Android back and a route change close it through OverlayRouteGuard, like every sheet.
export function NavDrawer({ onClose, instant, returnFocus }: { onClose: () => void; instant?: boolean; returnFocus?: unknown }) {
  const { color, radius, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const lang = useSession((s) => s.lang);
  const rtl = dirOf(lang) === 'rtl';
  const slideMs = useDur('sheet');
  const progress = useRef(new Animated.Value(instant ? 1 : 0)).current;
  useEffect(() => {
    // instant: the visual gate (`?sheet=sh-menu`) opens it with no entrance animation, like Sheet.
    if (instant) return;
    const anim = Animated.timing(progress, { toValue: 1, duration: slideMs, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [progress, instant, slideMs]);
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [rtl ? SLIDE_DISTANCE : -SLIDE_DISTANCE, 0] });

  const firstRow = useRef<View>(null);
  const navigated = useRef(false);
  useEffect(() => {
    return () => {
      if (!navigated.current) a11yFocus(returnFocus);
    };
    // Once per opening: back out on unmount (returnFocus is fixed for an opening).
  }, []);
  // Focus in once the menu's open groups are known (the saved ones may still be loading on the first opening), so
  // the screen reader never lands on a row that then goes away.
  const focusFirstRow = useCallback(() => a11yFocus(firstRow.current), []);

  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }}>
      <Press
        testID="sheet-scrim"
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('sluiten', lang)}
        style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: color.scrim }}
      />
      <Animated.View
        testID="sheet-panel"
        accessibilityViewIsModal
        accessibilityLabel={t('menu', lang)}
        style={{
          position: 'absolute', top: 0, bottom: 0, start: 0,
          width: '84%', maxWidth: 300,
          backgroundColor: color.sheet,
          borderTopEndRadius: radius.sheet, borderBottomEndRadius: radius.sheet,
          // .sheet.drawer{padding:12px 12px 16px}, plus the status bar / gesture area on a device (0 on web).
          paddingTop: 12 + insets.top, paddingHorizontal: 12, paddingBottom: 16 + insets.bottom,
          transform: [{ translateX }],
          ...boxShadow(shadow.sheet),
        }}
      >
        <Menu onClose={onClose} firstRowRef={firstRow} onNavigate={() => { navigated.current = true; }} onReady={focusFirstRow} />
      </Animated.View>
    </View>
  );
}
