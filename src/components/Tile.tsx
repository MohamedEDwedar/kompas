import { View } from 'react-native';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme, tint } from '@/lib/theme';

// `small`: the 32 px tile of a stacked chat suggestion (`.suggest.stack button .tile`, radius 9, 16 px icon).
export function Tile({ icon, color: fg, small }: { icon: IconName; color: string; small?: boolean }) {
  const { radius, size } = useTheme();
  const box = small ? 32 : size.tile;
  return (
    <View style={{ width: box, height: box, borderRadius: small ? 9 : radius.tile, backgroundColor: tint(fg, 0.14), alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={small ? 16 : size.icon} color={fg} />
    </View>
  );
}
