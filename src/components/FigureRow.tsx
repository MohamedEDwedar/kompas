import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { MoneyText } from './MoneyText';
import { useTheme } from '@/lib/theme';

// prototype FigureRow (`.figure-row`): a figure with its change under it; a tap opens the explanation.
// `delta` comes composed from the hook and is left out when nothing changed.
export function FigureRow({ label, cents, delta, onPress }: { label: string; cents: number; delta?: string | null; onPress: () => void }) {
  const { color } = useTheme();
  return (
    <Press onPress={onPress} style={{ width: '100%', paddingVertical: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
        <Txt textStyle={{ flexShrink: 1 }}>{label}</Txt>
        <MoneyText cents={cents} size="figure" />
      </View>
      {delta ? <Txt style="meta" color={color['ink-2']}>{delta}</Txt> : null}
    </Press>
  );
}
