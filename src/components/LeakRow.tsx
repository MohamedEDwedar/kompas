import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Avatar, initials } from './Avatar';
import { Sparkline } from './charts/Sparkline';
import { MoneyText } from './MoneyText';
import { useTheme, categoryColor } from '@/lib/theme';

// prototype/parts/7-js.html:162 leakRow(): `.row.two` (Avatar tinted by the LEAKC cycle, name/meta, an
// 80x28 Sparkline, whole-euro amount). Shared by the Insights overview's 3-row preview (`#leaks-preview`)
// and InsightsLeaks' full 5-row list (`#leaks-list`) — same markup, same function, only the row count
// differs (useInsights/useLeaks already select the right rows).
export function LeakRow({ name, meta, totalCents, series, colorKey }: { name: string; meta: string; totalCents: number; series: number[]; colorKey: string }) {
  const { color, size } = useTheme();
  const c = categoryColor(colorKey);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <Avatar initials={initials(name)} categoryKey={colorKey} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{name}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }} numberOfLines={1}>{meta}</Txt>
      </View>
      <Sparkline points={series} width={80} height={28} color={c} />
      <MoneyText cents={totalCents} size="m" whole />
    </View>
  );
}
