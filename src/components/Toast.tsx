import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

export function Toast({ text, action }: { text: string; action?: { label: string; onPress: () => void } }) {
  const { color, radius, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const [s1, s2] = shadow.card;
  return (
    <View
      accessibilityRole="alert"
      style={{
        // 90 clears TabBar's original 74px height by 16px; once TabBar grows by insets.bottom
        // (above) the toast has to grow the same amount to keep that clearance instead of
        // sliding down over the bar's now-taller background. Zero on web.
        position: 'absolute', start: 16, end: 16, bottom: 90 + insets.bottom,
        backgroundColor: color.ink, borderRadius: radius.button,
        paddingVertical: 12, paddingHorizontal: 16,
        flexDirection: 'row', alignItems: 'center', gap: 12,
        ...(Platform.OS === 'web'
          ? { boxShadow: `${s1.x}px ${s1.y}px ${s1.blur}px ${s1.spread}px ${s1.color}, ${s2.x}px ${s2.y}px ${s2.blur}px ${s2.spread}px ${s2.color}` }
          : { shadowColor: s1.color, shadowOffset: { width: s1.x, height: s1.y }, shadowOpacity: 1, shadowRadius: s1.blur, elevation: 4 }),
      }}
    >
      <Txt color={color.paper} textStyle={{ fontSize: 14, lineHeight: 20, flex: 1 }}>{text}</Txt>
      {action && (
        <Press onPress={action.onPress}>
          <Txt weight="600" color={color['hero-glow']} textStyle={{ fontSize: 14, lineHeight: 20 }}>{action.label}</Txt>
        </Press>
      )}
    </View>
  );
}
