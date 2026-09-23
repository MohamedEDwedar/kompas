import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Txt } from '../primitives/Txt';
import { MoneyText } from '../MoneyText';
import { useTheme } from '@/lib/theme';

// prototype/parts/7-js.html:155-160 renderInsights() donut + prototype/parts/1-head.html:346-353
// .donut-wrap/.donut-box/.donut-center/.legend. r=15.9 on a 42x42 viewBox makes the circle's
// circumference ~100, so plain (unitless) dasharray numbers double as percentages — the classic
// SVG "100% circle" trick the prototype relies on. The ring rotates -90deg as a whole (wrapping
// View, per the task ruling) so the first slice starts at 12 o'clock like the prototype's <svg>.
export function Donut({ slices, centerTop, centerBottom }: { slices: { key: string; label: string; cents: number; color: string }[]; centerTop: string; centerBottom: string }) {
  const { color: c } = useTheme();
  const total = slices.reduce((a, s) => a + s.cents, 0) || 1;
  let cum = 0;
  const arcs = slices.map((s) => {
    const len = (s.cents / total) * 100;
    const offset = cum;
    cum += len;
    return { ...s, len, offset };
  });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20, marginTop: 8 }}>
      {/* direction: 'ltr' pins the ring itself so it never mirrors in RTL — same rule as
          Sparkline's wrapper. .donut-wrap's flex row (this component's own outer View) still
          follows the ambient direction, so the ring/legend still swap sides in RTL exactly like
          the prototype (see design/reference/ar/insights.png vs en/insights.png: the ring is on
          the right and the legend on the left in Arabic, but the ring's own artwork is identical). */}
      <View testID="donut-ring" style={{ width: 120, height: 120, direction: 'ltr' }}>
        <View style={{ width: 120, height: 120, transform: [{ rotate: '-90deg' }] }}>
          <Svg width={120} height={120} viewBox="0 0 42 42">
            {arcs.map((s) => (
              <Circle
                key={s.key}
                testID="donut-slice"
                cx={21}
                cy={21}
                r={15.9}
                fill="none"
                stroke={s.color}
                strokeWidth={7}
                strokeDasharray={`${Math.max(0, s.len - 1.2).toFixed(4)} ${(100 - s.len + 1.2).toFixed(4)}`}
                strokeDashoffset={-s.offset}
                strokeLinecap="round"
              />
            ))}
          </Svg>
        </View>
        <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
          <Txt weight="600" textStyle={{ fontSize: 16, lineHeight: 20 }}>{centerTop}</Txt>
          <Txt style="small" color={c['ink-2']} textStyle={{ fontSize: 11, lineHeight: 14 }}>{centerBottom}</Txt>
        </View>
      </View>
      <View style={{ flex: 1, gap: 5 }}>
        {slices.map((s) => (
          <View key={s.key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: s.color, marginEnd: 8 }} />
              <Txt style="meta">{s.label}</Txt>
            </View>
            <MoneyText cents={s.cents} size="meta" whole />
          </View>
        ))}
      </View>
    </View>
  );
}
