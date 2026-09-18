import { Platform, View, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';

export function Button({ label, variant = 'primary', onPress, icon, style, small, autoWidth, color: fgOverride, padding, testID }: { label: string; variant?: 'primary' | 'secondary' | 'text' | 'danger'; onPress?: () => void; icon?: IconName; style?: ViewStyle; small?: boolean; autoWidth?: boolean; color?: string; padding?: number; testID?: string }) {
  const { color, radius, size, shadow } = useTheme();
  const [s1] = shadow.button;
  const height = small ? 36 : size.button;
  const isText = variant === 'text';
  // small reproduces the prototype's .confirm .actions .btn exactly: fixed auto width, no shadow.
  const wide = !isText && !autoWidth && !small;
  const borderRadius = small ? 10 : radius.button;
  const padH = padding ?? (isText ? 8 : small ? 18 : 20);
  const fontSize = small ? 14 : 16;
  const lineHeight = small ? 20 : 24;

  const bg = variant === 'secondary' ? color['brand-soft'] : 'transparent';
  const fg = fgOverride ?? (variant === 'primary' ? color['on-brand'] : variant === 'danger' ? color.over : color.brand);

  const shadowStyle: ViewStyle = small || variant !== 'primary' ? {} : Platform.OS === 'web'
    ? ({ boxShadow: `${s1.x}px ${s1.y}px ${s1.blur}px ${s1.spread}px ${s1.color}` } as ViewStyle)
    : { shadowColor: s1.color, shadowOffset: { width: s1.x, height: s1.y }, shadowOpacity: 1, shadowRadius: s1.blur, elevation: 3 };

  const outerStyle: ViewStyle[] = [
    { height, borderRadius, alignSelf: wide ? 'stretch' : 'flex-start', width: wide ? '100%' : undefined, backgroundColor: bg },
    shadowStyle,
    style as ViewStyle,
  ];
  const row = (
    <View style={{ flex: 1, paddingHorizontal: padH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      {icon && <Icon name={icon} size={20} color={fg} />}
      <Txt style="section" weight={isText ? '500' : '600'} color={fg} textStyle={{ fontSize, lineHeight }}>{label}</Txt>
    </View>
  );

  const body = variant === 'primary' ? (
    <LinearGradient testID={testID} colors={[color.brand, color['brand-deep']]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={outerStyle}>
      {row}
    </LinearGradient>
  ) : (
    <View testID={testID} style={outerStyle}>
      {row}
    </View>
  );

  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}
