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
//
// `marginTop` defaults to `.field{margin-top:16px}`'s own value. CSS collapses an adjacent
// `.section-header{margin-bottom:10px}` with this 16 into a single 16px gap (the larger of the two);
// RN never collapses margins, so a SliderField placed right after a SectionHeader needs the caller to
// pass `marginTop={16 - 10}` instead, or the gap doubles up to 26px (task-8-brief.md: verified live
// against the prototype's own element geometry via getBoundingClientRect — see PlanWhatIf.tsx).
export function SliderField({ label, valueLabel, value, min, max, step, marginTop = 16, onChange }: { label: string; valueLabel: string; value: number; min: number; max: number; step?: number; marginTop?: number; onChange: (v: number) => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const rtl = dirOf(lang) === 'rtl';
  return (
    <View style={{ marginTop }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        <Txt style="meta" color={color['ink-2']}>{label}</Txt>
        <Txt style="meta" color={color['ink-2']}>{valueLabel}</Txt>
      </View>
      <Slider
        testID="slider-field-slider"
        accessibilityLabel={label}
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
