import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { KvRow } from './KvRow';
import { Chip } from './Chip';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// Two prototype shapes for the same "title + status chip + meta line" block:
// - 'block' (default): prototype/parts/areas/settings-screens.html (Screen/SettingsBank's status
//   block) — sheet bg, radius.input, padding 14 16, no shadow.
// - 'card': the generic `.card` shape instead — sheet bg, radius.card, shadow.card, padding 12 16 (no screen uses it now).
//
// `title` is `string | ReactNode`: a plain string takes this component's own `bold`-equivalent styling; a ReactNode is rendered
// as-is via `k`, so the caller supplies its own matching text style (KvRow's `bold` stays string-only).
export function StatusCard({ title, chip, meta, variant = 'block', style, testID }: { title: ReactNode; chip: { label: string; status: 'fine' | 'tight' | 'over' }; meta: string; variant?: 'block' | 'card'; style?: ViewStyle; testID?: string }) {
  const { color, radius, shadow } = useTheme();
  const shellStyle: ViewStyle =
    variant === 'card'
      ? { backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 12, paddingHorizontal: 16, ...boxShadow(shadow.card) }
      : { backgroundColor: color.sheet, borderRadius: radius.input, paddingVertical: 14, paddingHorizontal: 16 };
  const titleNode = typeof title === 'string'
    ? <Txt weight="400" color={color.ink} textStyle={{ fontSize: 16, lineHeight: 20 }}>{title}</Txt>
    : title;
  return (
    <View testID={testID} style={[shellStyle, style]}>
      <KvRow k={titleNode} v={<Chip variant="status" status={chip.status} sm label={chip.label} />} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{meta}</Txt>
    </View>
  );
}
