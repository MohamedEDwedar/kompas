import { View } from 'react-native';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:312-313 .bar-share — 80x6 inline track (rule background), fill
// radius 3, margin-inline-end 8 to sit before the trailing "%" label the caller renders.
export function BarShare({ fraction, color }: { fraction: number; color?: string }) {
  const { color: c, category } = useTheme();
  const fill = color ?? category.boodschappen;
  const pct = Math.max(0, Math.min(100, fraction * 100));
  return (
    <View style={{ width: 80, height: 6, borderRadius: 3, backgroundColor: c.rule, marginEnd: 8, overflow: 'hidden' }}>
      <View testID="barshare-fill" style={{ width: `${pct}%`, height: '100%', backgroundColor: fill, borderRadius: 3 }} />
    </View>
  );
}
