import { ScrollView, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Tile } from './Tile';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// kompas-ui-spec.md §4 SuggestList (24 Sep 2026), prototype 1-head.html `.suggest`: under a running thread a
// horizontal row of brand-soft pills (h 36, radius 18) above the composer; on the empty chat `.suggest.stack`
// — sheet rows (min 52, radius 14, card shadow) with a 32 px chat tile, text in ink.
// `icon`: a leading glyph in each pill (the shopping list's Suggested chips carry a plus).
export function SuggestList({ items, onPress, stack, icon }: { items: string[]; onPress: (text: string) => void; stack?: boolean; icon?: IconName }) {
  const { color, space, shadow } = useTheme();
  if (stack) {
    return (
      <View style={{ marginTop: 16, gap: 8 }}>
        {items.map((text) => (
          <Press key={text} testID="suggest-row" onPress={() => onPress(text)} style={[{ minHeight: 52, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: color.sheet, flexDirection: 'row', alignItems: 'center', gap: 12 }, boxShadow(shadow.card)]}>
            <Tile small icon="chat" color={color.brand} />
            <Txt weight="500" textStyle={{ flex: 1, fontSize: 15, lineHeight: 20 }}>{text}</Txt>
          </Press>
        ))}
      </View>
    );
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: space.screen, paddingTop: 6, paddingBottom: 4 }}>
      {items.map((text) => (
        <Press key={text} testID="suggest-pill" onPress={() => onPress(text)} style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: color['brand-soft'], justifyContent: 'center', ...(icon && { flexDirection: 'row', alignItems: 'center', gap: 8 }) }}>
          {/* the prototype's inline `.ci` icon sits on the text baseline: 4 px above the pill's centre */}
          {icon && <View style={{ marginTop: -8 }}><Icon name={icon} size={14} color={color.brand} /></View>}
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{text}</Txt>
        </Press>
      ))}
    </ScrollView>
  );
}
