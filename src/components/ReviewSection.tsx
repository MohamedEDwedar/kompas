import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// prototype/parts/1-head.html:407-409 `.review-sec`/`.review-sec h3`/`.review-sec p`. Weekly review's own
// card shape (margin-top 16, sheet bg, radius card, padding 14 16, shadow) — distinct from the shared
// `Card` component's padding (4 16), so this is its own small wrapper rather than a Card variant.
export function ReviewSection({ title, children }: { title: string; children?: ReactNode }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View style={[{ marginTop: 16, backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 16 }, boxShadow(shadow.card)]}>
      <Txt weight="600" textStyle={{ fontSize: 16, lineHeight: 22, marginBottom: 6 }}>{title}</Txt>
      {children}
    </View>
  );
}
