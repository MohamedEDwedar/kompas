import { View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// `.list.card` behind a virtualised list (Winkels): the card (sheet, radius-card, shadow-card, 4 px top and bottom
// padding) drawn once, `height` tall, at the foot of the header that precedes the rows, so the rows that follow stay
// flat views — a long list neither nests them in one card nor draws a card per row. The rows keep the card's own
// 16 px side padding; the list's footer gives the last 4 px.
export const CARD_PAD = 4;

export function CardBackdrop({ height, marginTop = 16 }: { height: number; marginTop?: number }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View style={{ marginTop, height: CARD_PAD }}>
      <View pointerEvents="none" testID="card-backdrop" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height, backgroundColor: color.sheet, borderRadius: radius.card }, boxShadow(shadow.card)]} />
    </View>
  );
}
