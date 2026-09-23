import { View } from 'react-native';
import Slider from '@react-native-community/slider';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';

// prototype/parts/3-scan-plan.html:213-220 `.field`/`.lbl` (space-between label row) + `.slider`
// (`accent-color:var(--color-brand)` — brand track fill / thumb).
export function SliderField({ label, valueLabel, value, min, max, step, onChange }: { label: string; valueLabel: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  const { color } = useTheme();
  return (
    <View style={{ marginTop: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        <Txt style="meta" color={color['ink-2']}>{label}</Txt>
        <Txt style="meta" color={color['ink-2']}>{valueLabel}</Txt>
      </View>
      <Slider
        value={value}
        minimumValue={min}
        maximumValue={max}
        step={step}
        onValueChange={onChange}
        minimumTrackTintColor={color.brand}
        maximumTrackTintColor={color.rule}
        thumbTintColor={color.brand}
        style={{ width: '100%' }}
      />
    </View>
  );
}
