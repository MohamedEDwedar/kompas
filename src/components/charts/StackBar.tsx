import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { LtrText } from '../primitives/LtrText';
import { useTheme } from '@/lib/theme';
import { formatCents } from '@/lib/money';
import { useSession } from '@/state/session';

// kompas-ui-spec.md §4 StackBar (24 Sep 2026): a 10 px bar split proportionally per category (2 px gaps,
// category colours) with a legend of the three biggest, biggest first ("Boodschappen **€ 312**").
export function StackBar({ items, marginTop = 12 }: { items: { key: string; label: string; cents: number; color: string }[]; marginTop?: number }) {
  const { color: c } = useTheme();
  const lang = useSession((s) => s.lang);
  const top = [...items].sort((a, b) => b.cents - a.cents).slice(0, 3);
  return (
    <View>
      <View testID="stack-bar" style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, marginTop }}>
        {items.map((i) => <View key={i.key} style={{ flex: i.cents, minWidth: 3, backgroundColor: i.color, borderRadius: 2 }} />)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 10 }}>
        {top.map((i) => (
          <View key={i.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: i.color }} />
            <Txt testID="stack-legend-label" color={c['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{i.label}</Txt>
            <LtrText weight="600" color={c.ink} textStyle={{ fontSize: 13, lineHeight: 18 }}>{formatCents(i.cents, { lang, whole: true })}</LtrText>
          </View>
        ))}
      </View>
    </View>
  );
}
