import { View, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

export function Card({ children, style, padded = true, testID }: { children: ReactNode; style?: ViewStyle; padded?: boolean; testID?: string }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View testID={testID} style={[{ backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: padded ? 4 : 0, paddingHorizontal: padded ? 16 : 0 }, boxShadow(shadow.card), style]}>
      {children}
    </View>
  );
}
