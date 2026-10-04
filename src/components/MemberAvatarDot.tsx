import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, categoryColor, tint, mix } from '@/lib/theme';

// `.by .avatar.sm`: a 22 px circle in the member's colour with their first letter (SharedMarker, the shared fixed cost's row and card).
export function MemberAvatarDot({ name, hue }: { name: string; hue: string }) {
  const { color } = useTheme();
  const c = hue === 'brand' ? color.brand : categoryColor(hue);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: tint(c, 0.14), alignItems: 'center', justifyContent: 'center' }}>
      <Txt weight="600" color={mix(c, color.ink, 0.7)} textStyle={{ fontSize: 11, lineHeight: 11 }}>{name.trim().slice(0, 1).toUpperCase()}</Txt>
    </View>
  );
}
