import { SvgXml } from 'react-native-svg';
import type { ViewStyle } from 'react-native';
import { ICONS, type IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';

// Inline `style="width:16px;height:16px"` the prototype puts on small icons inside chips, row
// meta and the receipt link line (2-shell.html:98, 3-scan-plan.html:39) — a one-off, not a token.
export const ICON_SM = 16;

// size defaults to the size-icon token (`svg.i{width:var(--size-icon)}`, 1-head.html:105).
export function Icon({ name, size, color, strokeWidth = 1.75, style }: { name: IconName; size?: number; color?: string; strokeWidth?: number; style?: ViewStyle }) {
  const { color: c, size: sizes } = useTheme();
  const px = size ?? sizes.icon;
  // 1-head.html `.phone[dir="rtl"] use[href="#i-send"]{transform:scaleX(-1)}`: the paper plane points to the inline end.
  const mirror = useSession((s) => s.lang) === 'ar' && name === 'send';
  const { viewBox, body } = ICONS[name];
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" stroke="${color ?? c['ink-2']}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return <SvgXml testID={`icon-${name}`} xml={xml} width={px} height={px} style={mirror ? { ...style, transform: [{ scaleX: -1 }] } : style} />;
}

// prototype `.i.chev` (every row's trailing chevron) — 1-head.html:129 `.phone[dir="rtl"] .chev
// {transform:scaleX(-1)}`, so it points toward the row's inline end in Arabic too. CycleSelector's
// next-period chev-r is a plain `.i` (no mirror) and keeps using Icon directly.
export function RowChevron() {
  const { color } = useTheme();
  const rtl = useSession((s) => s.lang) === 'ar';
  return <Icon name="chev-r" color={color['ink-3']} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />;
}
