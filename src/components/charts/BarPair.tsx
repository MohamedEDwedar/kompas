import { View } from 'react-native';
import type { ReactNode } from 'react';
import { Txt } from '../primitives/Txt';
import { useTheme, tint, statusColor } from '@/lib/theme';

// prototype/parts/1-head.html `.barpair` (full width since 24 Sep 2026, kompas-ui-spec.md §4 BarPair):
// row 1 is the round category dot + label (15/20 500) and the caller's amount run on the right, plus the
// "+ € n" over chip; row 2 is a 10 px track — the planned bar (category at 16 %) with the actual bar on
// top (category colour, `over` when it passes the plan). `divider` draws the rule between pairs.
export function BarPair({ label, color, plannedFraction, actualFraction, over, overLabel, amount, divider }: { label: string; color: string; plannedFraction?: number; actualFraction: number; over?: boolean; overLabel?: string; amount: ReactNode; divider?: boolean }) {
  const { color: c } = useTheme();
  const actualColor = over ? statusColor('over').fg : color;
  const clamp = (f: number) => Math.max(0, Math.min(100, f * 100));
  return (
    <View style={[{ paddingVertical: 11, gap: 8 }, divider && { borderTopWidth: 1, borderTopColor: c.rule }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
          <Txt weight="500" textStyle={{ fontSize: 15, lineHeight: 20 }} numberOfLines={1}>{label}</Txt>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {amount}
          {over && overLabel ? (
            <View testID="barpair-over" style={{ marginStart: 6, backgroundColor: statusColor('over').bg, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
              <Txt style="small" weight="600" color={statusColor('over').fg} textStyle={{ fontSize: 13, lineHeight: 18 }}>{overLabel}</Txt>
            </View>
          ) : null}
        </View>
      </View>
      <View style={{ height: 10 }}>
        {plannedFraction !== undefined && (
          <View testID="barpair-planned" style={{ position: 'absolute', start: 0, top: 0, height: 10, borderRadius: 5, backgroundColor: tint(color, 0.16), width: `${clamp(plannedFraction)}%` }} />
        )}
        <View testID="barpair-actual" style={{ position: 'absolute', start: 0, top: 0, height: 10, borderRadius: 5, backgroundColor: actualColor, width: `${clamp(actualFraction)}%` }} />
      </View>
    </View>
  );
}
