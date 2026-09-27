import { StyleSheet, Text, type TextStyle, type TextProps, type StyleProp } from 'react-native';
import { Children, type ReactNode } from 'react';
import { isolateAmounts } from '@/i18n';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';
import { text } from '@theme';

export interface TxtProps extends Omit<TextProps, 'style'> { style?: keyof typeof text; color?: string; weight?: '400' | '500' | '600' | '700'; numeric?: boolean; textStyle?: StyleProp<TextStyle>; children?: ReactNode }
export function Txt({ style = 'body', color, weight, numeric, textStyle, children, ...rest }: TxtProps) {
  const lang = useSession((s) => s.lang);
  // Arabic with Arabic-Indic digits (Settings → Taal & thema): every number shown in ٠–٩, in the Arabic UI face
  // (Fraunces has no Arabic-Indic figures).
  const arabDigits = useSession((s) => lang === 'ar' && s.digits === 'arab');
  const { color: c } = useTheme();
  const t = text[style];
  const w = weight ?? t.fontWeight;
  // prototype/parts/1-head.html's RTL rules bump only body/meta text by 1px (16->17, 14->15);
  // title/section/small/amount styles are untouched.
  const rtlBump = lang === 'ar' && (style === 'body' || style === 'meta') ? 1 : 0;
  const flat = StyleSheet.flatten<TextStyle>([{ fontSize: t.fontSize + rtlBump, lineHeight: t.lineHeight, letterSpacing: t.letterSpacing, fontFamily: fontFamily(lang, w, t.role, numeric && !arabDigits), color: color ?? c.ink }, lang === 'ar' && { direction: 'rtl' as const }, numeric && { fontVariant: ['tabular-nums', 'lining-nums'] as TextStyle['fontVariant'] }, textStyle]);
  // prototype/parts/9-i18n.html:56 — t() LTR-isolates every amount in every Arabic text node. In an RTL
  // paragraph a bare "+ € 6" otherwise reorders to "6 € +". Strings that went through tr()/t() are already
  // isolated (isolateAmounts is idempotent); LtrText/MoneyText override to ltr and need none.
  return (
    <Text {...rest} style={flat}>
      {arabDigits ? toArabicDigits(flat.direction === 'rtl' ? isolateChildren(children) : children) : flat.direction === 'rtl' ? isolateChildren(children) : children}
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

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
function toArabicDigits(children: ReactNode): ReactNode {
  return Children.map(children, (k) => (typeof k === 'string' || typeof k === 'number' ? String(k).replace(/[0-9]/g, (d) => ARABIC_INDIC[Number(d)]) : k));
}
