import type { ReactNode } from 'react';
import { View } from 'react-native';

/** Stub: the tests come first (K-15). */
export function TileRow({ children, marginTop, testID }: { children: ReactNode; marginTop?: number; testID?: string }) {
  return <View testID={testID} style={{ flexDirection: 'row', gap: 10, marginTop }}>{children}</View>;
}
