import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { Card } from './Card';
import { useTheme, tint } from '@/lib/theme';

type Item = { icon: IconName; label: string; color: string; onPress: () => void };

// prototype/parts/1-head.html:175 `.quick{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}`:
// rows of three equal columns (a short last row keeps its cells one column wide, never stretched), and a
// grid row's cells stretch to its tallest one. RN has no grid, so each row is a flex row of `flex:1`
// cells, padded with empty cells to three.
const COLUMNS = 3;

export function QuickAction({ items }: { items: Item[] }) {
  const rows: (Item | null)[][] = [];
  for (let i = 0; i < items.length; i += COLUMNS) {
    const row: (Item | null)[] = items.slice(i, i + COLUMNS);
    while (row.length < COLUMNS) row.push(null);
    rows.push(row);
  }
  return (
    <View style={{ gap: 10, marginTop: 16 }}>
      {rows.map((row, r) => (
        <View key={r} testID="quick-row" style={{ flexDirection: 'row', gap: 10 }}>
          {row.map((item, c) => (item ? <Cell key={item.label} item={item} /> : <View key={`empty-${c}`} style={{ flex: 1 }} />))}
        </View>
      ))}
    </View>
  );
}

function Cell({ item }: { item: Item }) {
  const { color, size } = useTheme();
  return (
    <Press onPress={item.onPress} style={{ flex: 1 }}>
      <Card padded={false} style={{ flex: 1, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center', gap: 8 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: tint(item.color, 0.14), alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={item.icon} size={size.icon} color={item.color} strokeWidth={2} />
        </View>
        {/* prototype's `.quick button` sets only font-size:13px; line-height inherits .phone's body 24px. */}
        <Txt weight="500" color={color.ink} textStyle={{ fontSize: 13, lineHeight: 24, textAlign: 'center' }}>{item.label}</Txt>
      </Card>
    </Press>
  );
}
