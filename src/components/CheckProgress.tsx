import { View } from 'react-native';
import { Card } from './Card';
import { Steps, type StepItem } from './Steps';
import { Txt } from './primitives/Txt';
import { ProgressBar } from './charts/ProgressBar';
import { useTheme } from '@/lib/theme';

// prototype `.card[data-component=CheckProgress]` (Screen/ListDetail-Checking): "Checking prices", how far, a step per source
// (a store, or the price file) and the privacy line. The words come made by the screen.
export function CheckProgress({ title, count, fraction, steps, note }: { title: string; count: string; fraction: number; steps: StepItem[]; note: string }) {
  const { color } = useTheme();
  return (
    <Card testID="check-progress" padded={false} style={{ marginTop: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
        <Txt style="section">{title}</Txt>
        <Txt style="meta" color={color['ink-2']}>{count}</Txt>
      </View>
      <ProgressBar fraction={fraction} />
      <View style={{ marginTop: 12 }}><Steps items={steps} start /></View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{note}</Txt>
    </Card>
  );
}
