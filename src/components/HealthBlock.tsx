import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Arrow } from './Arrow';
import { Sparkline } from './charts/Sparkline';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// prototype/parts/1-head.html:398-401 `.review-sec`/`.kv` + `7-js.html:169` HealthBlock markup
// (`review-sec` card, `border-inline-start:4px solid <colour>`, a `.kv` row of amount-l+Arrow and
// the sparkline, then the title/meaning paragraphs).
// `first`: right under a section heading, whose 10 px and this card's 16 px are one gap of 16 in the frame (margins collapse in CSS).
export function HealthBlock({ value, glyph, tone, title, meaning, points, color: c, first }: { first?: boolean; value: string; glyph: 'up' | 'down' | 'flat'; tone: 'up' | 'down' | 'flat'; title: string; meaning: string; points: number[]; color: string }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View testID="health-block" style={[{ marginTop: first ? 6 : 16, backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 16, borderStartWidth: 4, borderStartColor: c }, boxShadow(shadow.card)]}>
      {/* `.kv{align-items:baseline}` as measured in the prototype: a 34 px row with the spark at the top, the
          amount 2 px down and the arrow 8 px under the amount's top. */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, minHeight: 32 }}>
        {/* `.phone[dir="rtl"] .t-amount-l{direction:ltr;unicode-bidi:isolate}` holds the figure and its arrow: neither mirrors. */}
        <View testID="health-value" style={{ flexDirection: 'row', direction: 'ltr', alignItems: 'flex-start', marginTop: 2 }}>
          <LtrText style="amount-l">{value}</LtrText>
          <View style={{ marginTop: 8 }}><Arrow dir={glyph} tone={tone} /></View>
        </View>
        <Sparkline points={points} width={120} height={36} box={{ width: 80, height: 28 }} color={c} />
      </View>
      <Txt weight="500">{title}</Txt>
      <Txt style="meta" color={color['ink-2']}>{meaning}</Txt>
    </View>
  );
}
