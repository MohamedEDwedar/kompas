import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useIsFabRoot } from '@/navigation/fabRoots';

export function Toast({ text, action }: { text: string; action?: { label: string; onPress: () => void } }) {
  const { color, radius, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const onFabRoot = useIsFabRoot();
  return (
    <View
      accessibilityRole="alert"
      style={{
        // 90 clears TabBar's original 74px height by 16px; once TabBar grows by insets.bottom
        // (above) the toast has to grow the same amount to keep that clearance instead of
        // sliding down over the bar's now-taller background. Zero on web.
        position: 'absolute', start: 16, end: 16, bottom: (onFabRoot ? 156 : 90) + insets.bottom, // 156 clears the + button (C2 R20)
        backgroundColor: color.ink, borderRadius: radius.button,
        paddingVertical: 12, paddingHorizontal: 16,
        flexDirection: 'row', alignItems: 'center', gap: 12,
        ...boxShadow(shadow.card),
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
