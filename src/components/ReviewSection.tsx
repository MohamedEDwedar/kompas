import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:407-409 `.review-sec`/`.review-sec h3`/`.review-sec p`. Weekly review's own
// card shape (margin-top 16, sheet bg, radius card, padding 14 16, shadow) — distinct from the shared
// `Card` component's padding (4 16), so this is its own small wrapper rather than a Card variant.
export function ReviewSection({ title, children }: { title: string; children?: ReactNode }) {
  const { color, radius, shadow } = useTheme();
  const [s1, s2] = shadow.card;
  const webShadow = Platform.OS === 'web'
    ? { boxShadow: `${s1.x}px ${s1.y}px ${s1.blur}px ${s1.spread}px ${s1.color}, ${s2.x}px ${s2.y}px ${s2.blur}px ${s2.spread}px ${s2.color}` }
    : { shadowColor: s1.color, shadowOffset: { width: s1.x, height: s1.y }, shadowOpacity: 1, shadowRadius: s1.blur, elevation: 2 };
  return (
    <View style={[{ marginTop: 16, backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 16 }, webShadow]}>
      <Txt weight="600" textStyle={{ fontSize: 16, lineHeight: 22, marginBottom: 6 }}>{title}</Txt>
      {children}
    </View>
  );
}
