import { View, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// `disabled`: `.btn:disabled` (a button that waits for input, e.g. Save on an empty name) — 45 % and no press.
export function Button({ label, variant = 'primary', onPress, icon, style, small, autoWidth, color: fgOverride, padding, height: heightOverride, fontSize: fontSizeOverride, testID, disabled }: { label: string; variant?: 'primary' | 'secondary' | 'text' | 'danger'; onPress?: () => void; icon?: IconName; style?: ViewStyle; small?: boolean; autoWidth?: boolean; color?: string; padding?: number; height?: number; fontSize?: number; testID?: string; disabled?: boolean }) {
  const { color, radius, size, shadow } = useTheme();
  // height/fontSize: an explicit override for a `.btn` used with its own inline style (e.g.
  // LiabilityCard's `.btn-row .btn{height:40px;font-size:14px}`, prototype/parts/4b-extra-screens.html:221)
  // that doesn't match either the normal or `small` preset — independent of `small` (which also changes
  // radius/padding/auto-width, none of which that row overrides).
  const height = heightOverride ?? (small ? 36 : size.button);
  const isText = variant === 'text';
  // small reproduces the prototype's .confirm .actions .btn exactly: fixed auto width, no shadow.
  const wide = !isText && !autoWidth && !small;
  const borderRadius = small ? 10 : radius.button;
  const padH = padding ?? (isText ? 8 : small ? 18 : 20);
  const fontSize = fontSizeOverride ?? (small ? 14 : 16);
  const lineHeight = small ? 20 : 24;

  const bg = variant === 'secondary' ? color['brand-soft'] : 'transparent';
  const fg = fgOverride ?? (variant === 'primary' ? color['on-brand'] : variant === 'danger' ? color.over : color.brand);

  const shadowStyle: ViewStyle = small || variant !== 'primary' ? {} : boxShadow(shadow.button);

  // A label that breaks over two lines (Android's largest text, a long word) makes the button taller; a caller that sets the height keeps it.
  const fixed = (style as ViewStyle | undefined)?.height != null;
  const outerStyle: ViewStyle[] = [
    { ...(fixed ? { height } : { minHeight: height }), borderRadius, alignSelf: wide ? 'stretch' : 'flex-start', width: wide ? '100%' : undefined, backgroundColor: bg },
    shadowStyle,
    style as ViewStyle,
    ...(disabled ? [{ opacity: 0.45 }] : []),
  ];
  const row = (
    <View style={{ ...(fixed ? { flex: 1 } : { minHeight: height, paddingVertical: 4 }), paddingHorizontal: padH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      {icon && <Icon name={icon} color={fg} />}
      <Txt style="section" weight={isText ? '500' : '600'} color={fg} textStyle={{ fontSize, lineHeight, textAlign: 'center' }}>{label}</Txt>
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

  if (disabled) return <Press disabled accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: true }}>{body}</Press>;
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}
