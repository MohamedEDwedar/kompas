import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from '../primitives/Txt';
import { useTheme, tint } from '@/lib/theme';

// prototype/parts/1-head.html .bars12 (24 Sep 2026, kompas-ui-spec.md §5.19a): past cycles in brand at
// 24 %, the current cycle a currentColor → currentColorEnd gradient; the median a solid brand line with
// a brand-soft label at the start, the reference (Nibud) a dashed ink-3 line with a neutral sheet label at
// the end — reference lines never use status colours.
export function CycleBars({ values, max, currentIndex, currentColor, currentColorEnd, median, medianLabel, reference, height = 132, marginTop = 30 }: { values: number[]; max: number; currentIndex: number; currentColor: string; currentColorEnd?: string; median?: number; medianLabel?: string; reference?: { value: number; label: string }; height?: number; marginTop?: number }) {
  const { color: c } = useTheme();
  const label = (bg: string, fg: string, border?: string) => ({ position: 'absolute' as const, top: -22, backgroundColor: bg, borderWidth: border ? 1 : 0, borderColor: border, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 9 });
  return (
    <View style={{ height, marginTop, borderBottomWidth: 1, borderBottomColor: c.rule, flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
      {values.map((v, i) => {
        const isCur = i === currentIndex;
        const style = { flex: 1, height: `${(v / max) * 100}%` as `${number}%`, borderTopLeftRadius: 5, borderTopRightRadius: 5 };
        return isCur
          ? <LinearGradient key={i} testID="cycle-bar" colors={[currentColor, currentColorEnd ?? currentColor]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={style} />
          : <View key={i} testID="cycle-bar" style={[style, { backgroundColor: tint(c.brand, 0.24) }]} />;
      })}
      {reference && (
        <View testID="cycle-reference" style={{ position: 'absolute', left: 0, right: 0, bottom: `${(reference.value / max) * 100}%`, borderTopWidth: 2, borderStyle: 'dashed', borderTopColor: c['ink-3'] }}>
          <View style={[label(c.sheet, c['ink-2'], c.rule), { end: 0 }]}>
            <Txt style="small" weight="500" color={c['ink-2']} textStyle={{ fontSize: 12, lineHeight: 16 }}>{reference.label}</Txt>
          </View>
        </View>
      )}
      {median !== undefined && (
        <View testID="cycle-median" style={{ position: 'absolute', left: 0, right: 0, bottom: `${(median / max) * 100}%`, borderTopWidth: 2, borderTopColor: c.brand }}>
          {medianLabel ? (
            <View style={[label(c['brand-soft'], c.brand), { start: 0 }]}>
              <Txt style="small" weight="500" color={c.brand} textStyle={{ fontSize: 12, lineHeight: 16 }}>{medianLabel}</Txt>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}
