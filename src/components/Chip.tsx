import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon, ICON_SM } from './Icon';
import type { IconName } from './icons.gen';
import { largeText } from '@/lib/largeText';
import { useTheme, categoryColor, statusColor, tint, mix } from '@/lib/theme';

// prototype/parts/1-head.html `.chip` (radius-chip, pill since 24 Sep 2026). icon: a leading icon (count
// chips); iconEnd: a trailing one (Transactions' filter chips `Deze periode <svg chev-d>`).
// `ci`: the prototype's `.ci` leading icon (14 px, 4 px before the label; the shopping list's chips).
// Variants: category (label = category colour mixed 70 % with ink, on a 12 % tint) · status · count ·
// `brand`: `.chip.cat` in the brand colour (an offer, "confirmed").
// `sm` grows with the text: at 200 % a fixed 22 px cut the word in two (Plan → Due), and one line cut off "Cheapest found" (a list's prices).
// filter (36 px, radius 18) · review (the "?" needs-review mark: 20 px, dashed ink-3 hairline, no fill).
export function Chip({ label, variant = 'default', categoryKey, status, sm, icon, iconEnd, pressed, onPress, testID, ci, brand }: { label: string; variant?: 'default' | 'category' | 'status' | 'count' | 'filter' | 'review'; categoryKey?: string; status?: 'fine' | 'tight' | 'over'; sm?: boolean; icon?: IconName; iconEnd?: IconName; pressed?: boolean; onPress?: () => void; testID?: string; ci?: boolean; brand?: boolean }) {
  const { color, radius, size } = useTheme();
  let bg: string = color.paper, fg: string = color['ink-2'], border: string = 'transparent', h = sm ? 22 : size.chip, px = sm ? 7 : 10, fs = 12, lh = 16, r: number = radius.chip, dashed = false;
  if (brand) { fg = mix(color.brand, color.ink, 0.7); bg = tint(color.brand, 0.12); } // `.chip.cat` with --c: the brand colour (an offer, an agreement)
  if (variant === 'category' && categoryKey) { const c = categoryColor(categoryKey); fg = mix(c, color.ink, 0.7); bg = tint(c, 0.12); }
  if (variant === 'status' && status) { ({ fg, bg } = statusColor(status)); }
  if (variant === 'count') { fg = color.brand; bg = color['brand-soft']; h = 34; px = 14; fs = 14; lh = 20; }
  if (variant === 'filter') { h = 36; px = 14; fs = 14; lh = 20; r = 18; bg = pressed ? color['brand-soft'] : color.sheet; border = pressed ? color.brand : color.rule; fg = pressed ? color.brand : color.ink; }
  if (variant === 'review') { h = 20; px = 6; bg = 'transparent'; border = color['ink-3']; dashed = true; }
  const body = (
    <View testID={testID} style={{ ...(sm ? { minHeight: h } : { height: h }), paddingHorizontal: px, borderRadius: r, backgroundColor: bg, borderWidth: 1, borderColor: border, borderStyle: dashed ? 'dashed' : 'solid', flexDirection: 'row', alignItems: 'center', gap: ci ? 4 : 6, alignSelf: 'flex-start' }}>
      {icon && <Icon name={icon} size={ci ? 14 : ICON_SM} color={fg} />}
      <Txt style="small" weight="500" color={fg} textStyle={{ fontSize: fs, lineHeight: lh }} numberOfLines={sm && largeText() ? undefined : 1}>{label}</Txt>
      {iconEnd && <Icon name={iconEnd} size={ICON_SM} color={fg} />}
    </View>
  );
  // The 34 / 36 px pills reach the 48 px target through hitSlop; a filter chip is a toggle and says which state it is in.
  const slop = variant === 'filter' ? 6 : variant === 'count' ? 7 : 0;
  return onPress ? <Press onPress={onPress} hitSlop={slop || undefined} accessibilityState={variant === 'filter' ? { selected: !!pressed } : undefined}>{body}</Press> : body;
}
