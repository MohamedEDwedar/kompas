import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { Card } from './Card';
import { useTheme, tint } from '@/lib/theme';

export function QuickAction({ items }: { items: { icon: IconName; label: string; color: string; onPress: () => void }[] }) {
  const { color, size } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
      {items.map((item) => (
        <Press key={item.label} onPress={item.onPress} style={{ flexBasis: '31%', flexGrow: 1 }}>
          <Card padded={false} style={{ borderRadius: 14, paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center', gap: 8 }}>
            <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: tint(item.color, 0.14), alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={item.icon} size={size.icon} color={item.color} strokeWidth={2} />
            </View>
            {/* prototype's `.quick button` sets only font-size:13px; line-height inherits .phone's body 24px. */}
            <Txt weight="500" color={color.ink} textStyle={{ fontSize: 13, lineHeight: 24, textAlign: 'center' }}>{item.label}</Txt>
          </Card>
        </Press>
      ))}
    </View>
  );
}
