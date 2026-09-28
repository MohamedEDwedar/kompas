import { View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Card } from './Card';
import { BEZEL } from './charts/Donut';
import { useTheme, tint } from '@/lib/theme';
import { formatCents, formatPercent } from '@/lib/money';
import { useSession } from '@/state/session';

// kompas-ui-spec.md §4 Breakdown (24 Sep 2026): the Insights card — title and the delta sentence (plain
// ink-2, never a status colour), a 172 px donut of every variable category (stroke 6.5, round caps, the
// compass bezel) with the total in the centre, and a ranked legend: dot · name · share bar · amount · %.
// `totalCents` is the centre figure when the period headline differs from the budgets' sum (Insights shows
// the variable-spend headline, € 642, over budgets that add up to € 643).
export function Breakdown({ title, delta, centerLabel, totalCents, items }: { title: string; delta?: string; centerLabel: string; totalCents?: number; items: { key: string; label: string; cents: number; color: string }[] }) {
  const { color: c } = useTheme();
  const lang = useSession((s) => s.lang);
  const total = items.reduce((a, i) => a + i.cents, 0) || 1;
  const max = Math.max(1, ...items.map((i) => i.cents));
  let cum = 0;
  const arcs = items.map((i) => { const len = (i.cents / total) * 100; const off = cum; cum += len; return { ...i, len, off }; });
  return (
    <Card padded={false} testID="breakdown" style={{ marginTop: 14, padding: 16 }}>
      {/* `.kv`: min-height 32, centred. */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 32 }}>
        <Txt style="section">{title}</Txt>
        {delta ? <Txt style="meta" color={c['ink-2']} textStyle={{ flexShrink: 1, textAlign: 'right' }}>{delta}</Txt> : null}
      </View>
      <View style={{ alignItems: 'center', gap: 16, marginTop: 12 }}>
        <View style={{ width: 172, height: 172, direction: 'ltr' }}>
          <View style={{ width: 172, height: 172, transform: [{ rotate: '-90deg' }] }}>
            <Svg width={172} height={172} viewBox="0 0 42 42">
              {BEZEL.map((b, i) => <Line key={i} {...b} stroke={c['ink-3']} strokeWidth={0.45} opacity={0.55} />)}
              {arcs.map((a) => (
                <Circle key={a.key} cx={21} cy={21} r={15.9} fill="none" stroke={a.color} strokeWidth={6.5} strokeLinecap="round" strokeDasharray={`${Math.max(0, a.len - 1.4).toFixed(4)} ${(100 - a.len + 1.4).toFixed(4)}`} strokeDashoffset={-a.off} />
              ))}
            </Svg>
          </View>
          <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
            <LtrText style="figure" textStyle={{ fontSize: 32, lineHeight: 36 }}>{formatCents(totalCents ?? total, { lang, whole: true })}</LtrText>
            <Txt color={c['ink-2']} textStyle={{ fontSize: 13, lineHeight: 16 }}>{centerLabel}</Txt>
          </View>
        </View>
        {/* `.legend2` rows inherit the 24 px body line height; 9 px apart. */}
        <View style={{ width: '100%', gap: 9 }}>
          {items.map((i) => (
            <View key={i.key} testID="breakdown-row" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 24 }}>
              <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: i.color }} />
              <Txt numberOfLines={1} textStyle={{ width: 112, fontSize: 14, lineHeight: 20 }}>{i.label}</Txt>
              <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: tint(i.color, 0.14), overflow: 'hidden' }}>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: i.color, width: `${Math.round((i.cents / max) * 100)}%` }} />
              </View>
              <LtrText weight="600" textStyle={{ fontSize: 14, lineHeight: 20 }}>{formatCents(i.cents, { lang, whole: true })}</LtrText>
              <LtrText color={c['ink-2']} textStyle={{ width: 34, textAlign: 'right', fontSize: 12, lineHeight: 20 }}>{formatPercent((i.cents / total) * 100, { lang })}</LtrText>
            </View>
          ))}
        </View>
      </View>
    </Card>
  );
}
