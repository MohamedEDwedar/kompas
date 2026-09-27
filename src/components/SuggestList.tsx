import { ScrollView, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Tile } from './Tile';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// kompas-ui-spec.md §4 SuggestList (24 Sep 2026), prototype 1-head.html `.suggest`: under a running thread a
// horizontal row of brand-soft pills (h 36, radius 18) above the composer; on the empty chat `.suggest.stack`
// — sheet rows (min 52, radius 14, card shadow) with a 32 px chat tile, text in ink.
export function SuggestList({ items, onPress, stack }: { items: string[]; onPress: (text: string) => void; stack?: boolean }) {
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
        <Press key={text} testID="suggest-pill" onPress={() => onPress(text)} style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: color['brand-soft'], justifyContent: 'center' }}>
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{text}</Txt>
        </Press>
      ))}
    </ScrollView>
  );
}
