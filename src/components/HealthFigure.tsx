import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Arrow } from './Arrow';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// prototype/parts/1-head.html:405-408 `.health`/`.health div`/`.health div .n`/`.health div small`.
export function HealthFigure({ items }: { items: { value: string; label: string; glyph: 'up' | 'down' | 'flat'; tone: 'up' | 'down' | 'flat'; color: string }[] }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
      {items.map((item, i) => (
        <View key={i} style={[{ flexBasis: '48%', flexGrow: 1, backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: 3, borderTopColor: item.color }, boxShadow(shadow.card)]}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {/* `.phone[dir="rtl"] .health .n{direction:ltr;unicode-bidi:isolate}` — the figure never mirrors. */}
            <LtrText style="figure" textStyle={{ fontSize: 28, lineHeight: 32 }}>{item.value}</LtrText>
            <Arrow dir={item.glyph} tone={item.tone} />
          </View>
          <Txt style="meta" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{item.label}</Txt>
        </View>
      ))}
    </View>
  );
}
