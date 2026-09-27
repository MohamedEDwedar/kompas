import { View, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// `padded={false}` sets no padding at all, so a caller's shorthand `padding` is not outranked by a
// longhand zero (React Native resolves paddingVertical over padding whatever the order).
export function Card({ children, style, padded = true, testID }: { children: ReactNode; style?: ViewStyle; padded?: boolean; testID?: string }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View testID={testID} style={[{ backgroundColor: color.sheet, borderRadius: radius.card, ...(padded && { paddingVertical: 4, paddingHorizontal: 16 }) }, boxShadow(shadow.card), style]}>
      {children}
    </View>
  );
}
