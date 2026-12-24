import { useContext } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Avatar } from './Avatar';
import { ListSeparatorContext } from './List';
import { Tile } from './Tile';
import { Sparkline } from './charts/Sparkline';
import { MoneyText } from './MoneyText';
import { useTheme, categoryColor } from '@/lib/theme';

// prototype LeakRow (`.row.two`): the shop's badge (a receipt tile for the receipt kinds), the name (which wraps), the
// meta line and why it is a leak, and the total above its sparkline. A custom range has no series and draws no line.
// Its lines outgrow the row's min-height, so it draws its own separator (List.tsx).
export const LeakRow = Object.assign(function LeakRow({ name, badge, meta, why, totalCents, series, colorKey, onPress }: {
  name: string; badge: string | null; meta: string | null; why: string | null; totalCents: number; series: number[]; colorKey: string; onPress: () => void;
}) {
  const { color, size } = useTheme();
  const separator = useContext(ListSeparatorContext);
  const c = categoryColor(colorKey);
  return (
    <Press onPress={onPress} style={{ width: '100%' }}>
      <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8 }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
        {badge ? <Avatar initials={badge} categoryKey={colorKey} tile /> : <Tile icon="receipt" color={c} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="500">{name}</Txt>
          {meta && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{meta}</Txt>}
          {why && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{why}</Txt>}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <MoneyText cents={totalCents} />
          {series.length > 0 && <Sparkline points={series} width={80} height={28} color={c} />}
        </View>
      </View>
    </Press>
  );
}, { ownsSeparator: true as const });
