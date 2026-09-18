import { Children } from 'react';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Card } from './Card';
import { useTheme } from '@/lib/theme';

export function List({ children, card }: { children: ReactNode; card?: boolean }) {
  const { color } = useTheme();
  const rows = Children.toArray(children);
  const body = (
    <View>
      {rows.map((child, i) => (
        <View key={i} style={i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined}>
          {child}
        </View>
      ))}
    </View>
  );
  return card ? <Card>{body}</Card> : body;
}
