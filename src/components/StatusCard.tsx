import { View, type ViewStyle } from 'react-native';
import { KvRow } from './KvRow';
import { Chip } from './Chip';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';

// prototype/parts/4-insights-settings.html:158-161 (Screen/SettingsBank's status block): sheet bg,
// radius.input, padding 14 16, a bold title + status chip on the kv row, a meta line under it. Server
// (4c-extra-screens.html:120) and Telegram (:190) reuse the same shape via the generic `.card` class
// with padding 12 16 instead — a prototype inconsistency between the two markups; this component
// follows the Bank screen's dedicated block per the task brief ("padding 14 16").
export function StatusCard({ title, chip, meta, style }: { title: string; chip: { label: string; status: 'fine' | 'tight' | 'over' }; meta: string; style?: ViewStyle }) {
  const { color, radius } = useTheme();
  return (
    <View style={[{ backgroundColor: color.sheet, borderRadius: radius.input, paddingVertical: 14, paddingHorizontal: 16 }, style]}>
      <KvRow k="" bold={title} v={<Chip variant="status" status={chip.status} sm label={chip.label} />} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{meta}</Txt>
    </View>
  );
}
