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
// - 'card': the generic `.card` class Server (4c-extra-screens.html:120) and Telegram (:190) use for
//   the same shape instead — sheet bg, radius.card, shadow.card, padding 12 16 (the inline override
//   both instances use, not `.card`'s own default 4 16).
//
// `title` is `string | ReactNode` (loosened from `string`, review fix on task-7 5cc0607) so a caller can
// force part of it LTR — Telegram's "@kompas_mo_bot" (its prototype screen is gone from prototype/parts/areas) needs
// `<LtrText>`, same UBA leading-neutral bug as ListRow's `valueLtr`. A plain string still renders through
// this component's own `bold`-equivalent styling exactly as before (KvRow's `bold` prop itself stays
// string-only per the D3 ruling to keep it "exactly as specced" — this branches before reaching it,
// rather than loosening KvRow); a ReactNode is rendered as-is via `k`, so the caller supplies its own
// matching text style (see Telegram.tsx).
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
