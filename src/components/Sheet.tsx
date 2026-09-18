import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Dimensions, Easing, ScrollView, View } from 'react-native';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { t } from '@/i18n';

const SLIDE_MS = 220; // dur.sheet fallback: theme/tokens.ts exports no durations yet
const SLIDE_DISTANCE = Dimensions.get('window').height;

export function Sheet({ children, sticky, onClose }: { children: ReactNode; sticky?: ReactNode; onClose: () => void }) {
  const { color, radius, space } = useTheme();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.timing(progress, { toValue: 1, duration: SLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [progress]);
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
        accessibilityViewIsModal
        style={{
          position: 'absolute', start: 0, end: 0, bottom: 0, maxHeight: '88%',
          backgroundColor: color.sheet,
          borderTopStartRadius: radius.sheet, borderTopEndRadius: radius.sheet,
          paddingTop: 8, paddingHorizontal: space.sheet, paddingBottom: space.sheet,
          transform: [{ translateY }],
        }}
      >
        <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: color.rule, alignSelf: 'center', marginBottom: 12 }} />
        <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>{children}</ScrollView>
        {sticky && <View style={{ paddingTop: 16 }}>{sticky}</View>}
      </Animated.View>
    </View>
  );
}
