import { View, type ViewStyle } from 'react-native';
import { KvRow } from './KvRow';
import { Chip } from './Chip';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// Two prototype shapes for the same "title + status chip + meta line" block:
// - 'block' (default): prototype/parts/4-insights-settings.html:158-161 (Screen/SettingsBank's status
//   block) — sheet bg, radius.input, padding 14 16, no shadow.
// - 'card': the generic `.card` class Server (4c-extra-screens.html:120) and Telegram (:190) use for
//   the same shape instead — sheet bg, radius.card, shadow.card, padding 12 16 (the inline override
//   both instances use, not `.card`'s own default 4 16).
export function StatusCard({ title, chip, meta, variant = 'block', style, testID }: { title: string; chip: { label: string; status: 'fine' | 'tight' | 'over' }; meta: string; variant?: 'block' | 'card'; style?: ViewStyle; testID?: string }) {
  const { color, radius, shadow } = useTheme();
  const shellStyle: ViewStyle =
    variant === 'card'
      ? { backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 12, paddingHorizontal: 16, ...boxShadow(shadow.card) }
      : { backgroundColor: color.sheet, borderRadius: radius.input, paddingVertical: 14, paddingHorizontal: 16 };
  return (
    <View testID={testID} style={[shellStyle, style]}>
      <KvRow k="" bold={title} v={<Chip variant="status" status={chip.status} sm label={chip.label} />} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{meta}</Txt>
    </View>
  );
}
