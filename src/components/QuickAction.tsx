import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { Card } from './Card';
import { useTheme, tint } from '@/lib/theme';

type Item = { icon: IconName; label: string; onPress: () => void };

// kompas-ui-spec.md §4 QuickAction (24 Sep 2026): one Card of equal segments split by hairlines; each is a
// 40 px brand-tinted icon tile over a 13 px label. Icons are brand blue only, never a category colour.
export function QuickAction({ items }: { items: Item[] }) {
  const { color } = useTheme();
  return (
    <Card padded={false} testID="quick-row" style={{ flexDirection: 'row', marginTop: 14, padding: 6 }}>
      {items.map((item, i) => (
        <Press key={item.label} testID="quick-item" onPress={item.onPress} style={[{ flex: 1, alignItems: 'center', gap: 6, paddingTop: 10, paddingBottom: 8, paddingHorizontal: 4 }, i > 0 && { borderStartWidth: 1, borderStartColor: color.rule }]}>
          <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: tint(color.brand, 0.12), alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={item.icon} color={color.brand} strokeWidth={2} />
          </View>
          <Txt weight="500" color={color.ink} textStyle={{ fontSize: 13, lineHeight: 18, textAlign: 'center' }}>{item.label}</Txt>
        </Press>
      ))}
    </Card>
  );
}
