import { Platform, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:403-404 `.suggest button`. task-11-brief.md controller ruling 2: NOT
// `Button variant="text"` — that component is a fixed 48px box (ReceiptDetail/TransactionDetail/Banner
// are correctly built around it), while this row's height is auto (padding around one line of text), so
// a Button here would silently add height and push everything below it down, same mistake Task 10 made.
export function SuggestList({ items, onPress }: { items: string[]; onPress: (text: string) => void }) {
  const { color, radius, shadow } = useTheme();
  const [s1, s2] = shadow.card;
  const webShadow = Platform.OS === 'web'
    ? { boxShadow: `${s1.x}px ${s1.y}px ${s1.blur}px ${s1.spread}px ${s1.color}, ${s2.x}px ${s2.y}px ${s2.blur}px ${s2.spread}px ${s2.color}` }
    : { shadowColor: s1.color, shadowOffset: { width: s1.x, height: s1.y }, shadowOpacity: 1, shadowRadius: s1.blur, elevation: 2 };
  return (
    <View style={{ marginTop: 24, gap: 8 }}>
      {items.map((text) => (
        <Press key={text} onPress={() => onPress(text)} style={[{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.button, backgroundColor: color.sheet }, webShadow]}>
          <Txt weight="500" color={color.brand}>{text}</Txt>
        </Press>
      ))}
    </View>
  );
}
