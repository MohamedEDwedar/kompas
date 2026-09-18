import { SvgXml } from 'react-native-svg';
import type { ViewStyle } from 'react-native';
import { ICONS, type IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';

export function Icon({ name, size = 20, color, strokeWidth = 1.75, style }: { name: IconName; size?: number; color?: string; strokeWidth?: number; style?: ViewStyle }) {
  const { color: c } = useTheme();
  const { viewBox, body } = ICONS[name];
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" stroke="${color ?? c['ink-2']}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return <SvgXml testID={`icon-${name}`} xml={xml} width={size} height={size} style={style} />;
}
