import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:366-370 .month-strip / prototype/parts/3-scan-plan.html:141-143.
// `label` is a pre-localized month abbreviation (same "presentational only" contract as the rest
// of src/components/charts — see Donut/CycleBars/Sparkline, none of which call tr()).
export function MonthStrip({ months }: { months: { label: string; on: boolean; income?: boolean; now?: boolean }[] }) {
  const { color: c, category } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 4, marginTop: 12 }}>
      {months.map((m, i) => {
        const dot = m.on ? (m.income ? category.inkomen : category.potjes) : c.rule;
        return (
          <View key={i} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            <View testID="month-dot" style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
            {/* prototype/parts/1-head.html:366-367 `.month-strip span` sets no line-height of its own, so
                it inherits `.phone`'s 24px (a length, not a unitless multiplier) rather than scaling with
                its 12px font — same class of bug as Transactions.tsx's own day-head comment; without this
                the whole card below (SectionHeader onward) measured a constant 8px short. */}
            <Txt style="small" weight={m.now ? '600' : '400'} color={m.now ? c.brand : c['ink-2']} textStyle={{ lineHeight: 24 }}>{m.label}</Txt>
          </View>
        );
      })}
    </View>
  );
}
