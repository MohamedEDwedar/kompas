import { View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { Txt } from '../primitives/Txt';
import { LtrText } from '../primitives/LtrText';
import { MoneyText } from '../MoneyText';
import { useTheme } from '@/lib/theme';

// prototype/parts/7-js.html renderInsights() donut + 1-head.html .donut-wrap/.donut-box/.donut-center/
// .legend. r=15.9 on a 42x42 viewBox makes the circumference ~100, so dasharray numbers double as
// percentages. 128 px since 24 Sep 2026, with the compass bezel (48 ticks, every 12th longer, ink-3 at
// 55 %) outside the ring and the centre figure in the display face (kompas-ui-spec.md §4 Donut).
export const BEZEL = Array.from({ length: 48 }, (_, i) => {
  const a = (i * 7.5 * Math.PI) / 180, o = i % 12 === 0 ? 19.4 : 19.9;
  return { x1: 21 + o * Math.cos(a), y1: 21 + o * Math.sin(a), x2: 21 + 20.7 * Math.cos(a), y2: 21 + 20.7 * Math.sin(a) };
});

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
      {/* direction: 'ltr' pins the ring so it never mirrors in RTL; the row still swaps ring and legend. */}
      <View testID="donut-ring" style={{ width: 128, height: 128, direction: 'ltr' }}>
        <View style={{ width: 128, height: 128, transform: [{ rotate: '-90deg' }] }}>
          <Svg width={128} height={128} viewBox="0 0 42 42">
            {BEZEL.map((b, i) => <Line key={i} {...b} stroke={c['ink-3']} strokeWidth={0.45} opacity={0.55} />)}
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
          <LtrText style="figure" textStyle={{ fontSize: 20, lineHeight: 24 }}>{centerTop}</LtrText>
          <Txt style="small" color={c['ink-2']} textStyle={{ fontSize: 11, lineHeight: 14 }}>{centerBottom}</Txt>
        </View>
      </View>
      <View style={{ flex: 1, gap: 7 }}>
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
