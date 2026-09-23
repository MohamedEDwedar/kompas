import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon, ICON_SM } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme, categoryColor, statusColor, tint } from '@/lib/theme';

// icon: a leading icon (Plan/Today's count chips, `<svg>` before the text); iconEnd: a trailing one
// (Transactions' filter chips, 2-shell.html:138 `Deze periode <svg chev-d>`).
export function Chip({ label, variant = 'default', categoryKey, status, sm, icon, iconEnd, pressed, onPress }: { label: string; variant?: 'default' | 'category' | 'status' | 'count' | 'filter'; categoryKey?: string; status?: 'fine' | 'tight' | 'over'; sm?: boolean; icon?: IconName; iconEnd?: IconName; pressed?: boolean; onPress?: () => void }) {
  const { color, radius, size } = useTheme();
  let bg: string = color.paper, fg: string = color['ink-2'], border: string = 'transparent', h = sm ? 22 : size.chip, px = sm ? 7 : 10, fs = 12, lh = 16;
  if (variant === 'category' && categoryKey) { fg = categoryColor(categoryKey); bg = tint(fg, 0.12); }
  if (variant === 'status' && status) { ({ fg, bg } = statusColor(status)); }
  if (variant === 'count') { fg = color.brand; bg = color['brand-soft']; h = 34; px = 14; fs = 14; lh = 20; }
  if (variant === 'filter') { h = 34; px = 12; fs = 14; lh = 20; bg = pressed ? color['brand-soft'] : color.sheet; border = pressed ? color.brand : color.rule; fg = pressed ? color.brand : color.ink; }
  const body = (
    <View style={{ height: h, paddingHorizontal: px, borderRadius: radius.chip, backgroundColor: bg, borderWidth: 1, borderColor: border, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
      {icon && <Icon name={icon} size={ICON_SM} color={fg} />}
      <Txt style="small" weight="500" color={fg} textStyle={{ fontSize: fs, lineHeight: lh }} numberOfLines={1}>{label}</Txt>
      {iconEnd && <Icon name={iconEnd} size={ICON_SM} color={fg} />}
    </View>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}
