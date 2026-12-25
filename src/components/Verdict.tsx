import { View } from 'react-native';
import type { AffordLine } from '@/hooks/affordLines';

export function Verdict(_: { word: 'yes' | 'notYet' | 'no'; lines: readonly AffordLine[] }) {
  return <View />;
}
