import { Platform, View, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { useTheme } from '@/lib/theme';

export function Card({ children, style, padded = true, testID }: { children: ReactNode; style?: ViewStyle; padded?: boolean; testID?: string }) {
  const { color, radius, shadow } = useTheme();
  const [s1, s2] = shadow.card;
  const webShadow = Platform.OS === 'web'
    ? { boxShadow: `${s1.x}px ${s1.y}px ${s1.blur}px ${s1.spread}px ${s1.color}, ${s2.x}px ${s2.y}px ${s2.blur}px ${s2.spread}px ${s2.color}` }
    : { shadowColor: s1.color, shadowOffset: { width: s1.x, height: s1.y }, shadowOpacity: 1, shadowRadius: s1.blur, elevation: 2 };
  return (
    <View testID={testID} style={[{ backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: padded ? 4 : 0, paddingHorizontal: padded ? 16 : 0 }, webShadow, style]}>
      {children}
    </View>
  );
}
