import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, categoryColor, tint } from '@/lib/theme';
import { color as palette } from '@theme';
export function initials(name: string): string {
  return name.replace(/[·,].*$/, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}
export function Avatar({ initials: text, categoryKey, income }: { initials: string; categoryKey?: string | null; income?: boolean }) {
  const { color, size } = useTheme();
  const fg = income ? palette.light['on-brand'] : categoryKey ? categoryColor(categoryKey) : color['ink-2']; // prototype .avatar.income is always white
  const bg = income ? categoryColor('inkomen') : tint(categoryKey ? categoryColor(categoryKey) : color['ink-2'], 0.14);
  return (
    <View style={{ width: size.avatar, height: size.avatar, borderRadius: 13, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Txt style="small" weight="600" color={fg} textStyle={{ fontSize: 13, lineHeight: 13, letterSpacing: 0.26 }}>{text}</Txt>
    </View>
  );
}
