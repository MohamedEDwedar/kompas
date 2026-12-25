import { StyleSheet, Text, type TextStyle, type TextProps, type StyleProp } from 'react-native';
import { Children, type ReactNode } from 'react';
import { isolateAmounts } from '@/i18n';
import { useTheme, fontFamily } from '@/lib/theme';
import { useShallow } from 'zustand/react/shallow';
import { runtime } from '@/platform/runtime';
import { useSession } from '@/state/session';
import { resolveDigits } from '@/lib/format';
import { text } from '@theme';

export interface TxtProps extends Omit<TextProps, 'style'> { style?: keyof typeof text; color?: string; weight?: '400' | '500' | '600' | '700'; numeric?: boolean; textStyle?: StyleProp<TextStyle>; children?: ReactNode }
// Android draws a text inside its own box only, and React Native ends the box at the last line's height: in Arabic the dots under a final ya
// lie a little below that. The box gets this much room, taken from its margin, so nothing moves (seen on Android 15, 24 Dec 2026).
const BELOW_LAST_LINE = 4;
const px = (...v: unknown[]): number => { const x = v.find((y) => y != null); return typeof x === 'number' ? x : 0; };

export function Txt({ style = 'body', color, weight, numeric, textStyle, children, ...rest }: TxtProps) {
  // Arabic-Indic digits (Arabic's default, Settings → Language & theme) are drawn in the Arabic UI face: Fraunces has no
  // Arabic-Indic figures. The digits themselves come from the formatters and the i18n layer (src/lib/format.ts), never
  // from here: Txt shows its text as given. Performance A: one subscription for both (every text on screen has it).
  const [lang, arabDigits] = useSession(useShallow((s) => [s.lang, resolveDigits(s.lang, s.digits) === 'arab'] as const));
  const { color: c } = useTheme();
  const t = text[style];
  const w = weight ?? t.fontWeight;
  // prototype/parts/1-head.html's RTL rules bump only body/meta text by 1px (16->17, 14->15);
  // title/section/small/amount styles are untouched.
  const rtlBump = lang === 'ar' && (style === 'body' || style === 'meta') ? 1 : 0;
  const flat = StyleSheet.flatten<TextStyle>([{ fontSize: t.fontSize + rtlBump, lineHeight: t.lineHeight, letterSpacing: t.letterSpacing, fontFamily: fontFamily(lang, w, t.role, numeric && !arabDigits), color: color ?? c.ink }, lang === 'ar' && { direction: 'rtl' as const }, numeric && { fontVariant: ['tabular-nums', 'lining-nums'] as TextStyle['fontVariant'] }, textStyle]);
  const boxed = lang === 'ar' && runtime.os === 'android'
    ? { ...flat, paddingBottom: px(flat.paddingBottom, flat.paddingVertical, flat.padding) + BELOW_LAST_LINE, marginBottom: px(flat.marginBottom, flat.marginVertical, flat.margin) - BELOW_LAST_LINE }
    : flat;
  // prototype/parts/9-i18n.html localizeNumbers — t() LTR-isolates every amount in every Arabic text node. In an RTL
  // paragraph an amount built from pieces otherwise reorders. Strings that went through tr()/t() are already
  // isolated (isolateAmounts is idempotent); LtrText/MoneyText override to ltr and need none.
  return (
    <Text {...rest} style={boxed}>
      {flat.direction === 'rtl' ? isolateChildren(children) : children}
    </Text>
  );
}

// Adjacent string/number children are joined first, so `{'+ '}{amount}` isolates as one "+ € 6" run.
function isolateChildren(children: ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  for (const k of Children.toArray(children)) {
    const prim = typeof k === 'string' || typeof k === 'number';
    if (prim && typeof out[out.length - 1] === 'string') out[out.length - 1] += String(k);
    else out.push(prim ? String(k) : k);
  }
  return out.map((k) => (typeof k === 'string' ? isolateAmounts(k, 'ar') : k));
}

