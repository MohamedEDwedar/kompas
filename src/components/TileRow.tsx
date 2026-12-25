import { Children, type ReactNode } from 'react';
import { View } from 'react-native';
import { isBigText } from '@/lib/bigText';

/** Tiles beside each other, 10 px apart (`.figs`, `.cat-grid`). With large text they stand below each other: half the width does not hold an amount or a name then. */
export function TileRow({ children, marginTop, testID }: { children: ReactNode; marginTop?: number; testID?: string }) {
  const big = isBigText();
  return (
    <View testID={testID} style={{ flexDirection: big ? 'column' : 'row', gap: 10, marginTop }}>
      {big ? Children.map(children, (tile) => <View>{tile}</View>) : children}
    </View>
  );
}
