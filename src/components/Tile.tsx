import { View } from 'react-native';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme, tint } from '@/lib/theme';

export function Tile({ icon, color: fg }: { icon: IconName; color: string }) {
  const { radius, size } = useTheme();
  return (
    <View style={{ width: size.tile, height: size.tile, borderRadius: radius.tile, backgroundColor: tint(fg, 0.14), alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={size.icon} color={fg} />
    </View>
  );
}
