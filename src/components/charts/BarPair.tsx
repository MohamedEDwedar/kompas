import { View } from 'react-native';
import type { ReactNode } from 'react';
import { Txt } from '../primitives/Txt';
import { tint, statusColor } from '@/lib/theme';

// prototype/parts/1-head.html:334-341 .barpair — grid 110px label / 1fr bars / auto amount.
// `label` and `amount` are already-localized (amount is a caller-composed ReactNode, e.g. a bold
// MoneyText + " van " + MoneyText run, matching .amt/.amt b) — this component only positions and
// colours the bars, same "presentational only" contract as Sparkline/Donut/CycleBars above.
export function BarPair({ label, color, plannedFraction, actualFraction, over, amount }: { label: string; color: string; plannedFraction?: number; actualFraction: number; over?: boolean; amount: ReactNode }) {
  const actualColor = over ? statusColor('over').fg : color;
  const clamp = (f: number) => Math.max(0, Math.min(100, f * 100));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
      <View style={{ width: 110, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
        <Txt style="meta" weight="500" numberOfLines={1}>{label}</Txt>
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        {plannedFraction !== undefined && (
          // .barpair .bar.planned (1-head.html:339) only overrides background/height on top of
          // .bar (1-head.html:338), so it inherits .bar's border-radius:4px, not a smaller radius.
          <View testID="barpair-planned" style={{ height: 4, borderRadius: 4, backgroundColor: tint(color, 0.18), width: `${clamp(plannedFraction)}%` }} />
        )}
        <View testID="barpair-actual" style={{ height: 8, borderRadius: 4, backgroundColor: actualColor, width: `${clamp(actualFraction)}%` }} />
      </View>
      <View style={{ alignItems: 'flex-end' }}>{amount}</View>
    </View>
  );
}
