import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// prototype/parts/1-head.html:403-404 `.suggest button`. task-11-brief.md controller ruling 2: NOT
// `Button variant="text"` — that component is a fixed 48px box (ReceiptDetail/TransactionDetail/Banner
// are correctly built around it), while this row's height is auto (padding around one line of text), so
// a Button here would silently add height and push everything below it down, same mistake Task 10 made.
export function SuggestList({ items, onPress }: { items: string[]; onPress: (text: string) => void }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View style={{ marginTop: 24, gap: 8 }}>
      {items.map((text) => (
        <Press key={text} onPress={() => onPress(text)} style={[{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.button, backgroundColor: color.sheet }, boxShadow(shadow.card)]}>
          <Txt weight="500" color={color.brand}>{text}</Txt>
        </Press>
      ))}
    </View>
  );
}
