import { Platform, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

export function Toast({ text, action }: { text: string; action?: { label: string; onPress: () => void } }) {
  const { color, radius, shadow } = useTheme();
  const [s1, s2] = shadow.card;
  return (
    <View
      accessibilityRole="alert"
      style={{
        position: 'absolute', start: 16, end: 16, bottom: 90,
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
