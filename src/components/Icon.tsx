import { SvgXml } from 'react-native-svg';
import type { ViewStyle } from 'react-native';
import { ICONS, type IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';

export function Icon({ name, size = 20, color, strokeWidth = 1.75, style }: { name: IconName; size?: number; color?: string; strokeWidth?: number; style?: ViewStyle }) {
  const { color: c } = useTheme();
  const { viewBox, body } = ICONS[name];
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" stroke="${color ?? c['ink-2']}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return <SvgXml testID={`icon-${name}`} xml={xml} width={size} height={size} style={style} />;
}

// prototype `.i.chev` (every row's trailing chevron) — 1-head.html:129 `.phone[dir="rtl"] .chev
// {transform:scaleX(-1)}`, so it points toward the row's inline end in Arabic too. CycleSelector's
// next-period chev-r is a plain `.i` (no mirror) and keeps using Icon directly.
export function RowChevron() {
  const { color } = useTheme();
  const rtl = useSession((s) => s.lang) === 'ar';
  return <Icon name="chev-r" size={20} color={color['ink-3']} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />;
}
