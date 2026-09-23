import { View } from 'react-native';
import Slider from '@react-native-community/slider';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { dirOf } from '@/i18n';

// prototype/parts/3-scan-plan.html:213-220 `.field`/`.lbl` (space-between label row) + `.slider`
// (`accent-color:var(--color-brand)` — brand track fill / thumb). design/reference/ar/plan-whatif.png:
// in RTL the whole track mirrors (filled segment to the right of the thumb, thumb at 1-fraction from
// the left) — `@react-native-community/slider` does not auto-mirror for RTL (no I18nManager
// detection), only a manual `inverted` prop, so pass it from the same dir source as
// MoneyText/ScreenHeader (`useSession` + `dirOf`).
export function SliderField({ label, valueLabel, value, min, max, step, onChange }: { label: string; valueLabel: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const rtl = dirOf(lang) === 'rtl';
  return (
    <View style={{ marginTop: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        <Txt style="meta" color={color['ink-2']}>{label}</Txt>
        <Txt style="meta" color={color['ink-2']}>{valueLabel}</Txt>
      </View>
      <Slider
        testID="slider-field-slider"
        value={value}
        minimumValue={min}
        maximumValue={max}
        step={step}
        onValueChange={onChange}
        inverted={rtl}
        minimumTrackTintColor={color.brand}
        maximumTrackTintColor={color.rule}
        thumbTintColor={color.brand}
        style={{ width: '100%' }}
      />
    </View>
  );
}
