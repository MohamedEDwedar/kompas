import { StyleSheet, Text, type TextStyle, type TextProps, type StyleProp } from 'react-native';
import type { ReactNode } from 'react';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';
import { text } from '@theme';

export interface TxtProps extends Omit<TextProps, 'style'> { style?: keyof typeof text; color?: string; weight?: '400' | '500' | '600' | '700'; numeric?: boolean; textStyle?: StyleProp<TextStyle>; children?: ReactNode }
export function Txt({ style = 'body', color, weight, numeric, textStyle, children, ...rest }: TxtProps) {
  const lang = useSession((s) => s.lang);
  const { color: c } = useTheme();
  const t = text[style];
  const w = weight ?? t.fontWeight;
  // prototype/parts/1-head.html's RTL rules bump only body/meta text by 1px (16->17, 14->15);
  // title/section/small/amount styles are untouched.
  const rtlBump = lang === 'ar' && (style === 'body' || style === 'meta') ? 1 : 0;
  return (
    <Text {...rest} style={StyleSheet.flatten([{ fontSize: t.fontSize + rtlBump, lineHeight: t.lineHeight, letterSpacing: t.letterSpacing, fontFamily: fontFamily(lang, w), color: color ?? c.ink }, lang === 'ar' && { direction: 'rtl' as const }, numeric && { fontVariant: ['tabular-nums', 'lining-nums'] }, textStyle])}>
      {children}
    </Text>
  );
}
