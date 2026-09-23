import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Tile } from './Tile';
import { MoneyText } from './MoneyText';
import { useTheme, statusColor } from '@/lib/theme';

// prototype/parts/7b-extra-js.html:49 `moverRow`: `.row.two` with an "insight" tile, name/category,
// and a signed whole-euro amount coloured tight (spent more) or fine (spent less). Not a button in
// the prototype (no onclick) — static, unlike RankedRow.
export function MoverRow({ name, category, deltaCents, color: c }: { name: string; category: string; deltaCents: number; color: string }) {
  const { color, size } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <Tile icon="insight" color={c} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{name}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{category}</Txt>
      </View>
      <MoneyText cents={deltaCents} size="m" sign="plus" whole color={statusColor(deltaCents > 0 ? 'tight' : 'fine').fg} />
    </View>
  );
}
