import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

export function Toast({ text, action }: { text: string; action?: { label: string; onPress: () => void } }) {
  const { color, radius, shadow } = useTheme();
  const [s1] = shadow.card;
  return (
    <View
      accessibilityRole="alert"
      style={{
        position: 'absolute', start: 16, end: 16, bottom: 90,
        backgroundColor: color.ink, borderRadius: radius.button,
        paddingVertical: 12, paddingHorizontal: 16,
        flexDirection: 'row', alignItems: 'center', gap: 12,
        shadowColor: s1.color, shadowOffset: { width: s1.x, height: s1.y }, shadowOpacity: 1, shadowRadius: s1.blur, elevation: 4,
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
