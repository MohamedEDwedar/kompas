import { Text } from 'react-native';
import { LtrText } from './primitives/LtrText';
import { onOneLine } from '@/lib/bigText';
import { formatCents, splitCents } from '@/lib/money';
import { useTheme, fontFamily } from '@/lib/theme';
import { useShallow } from 'zustand/react/shallow';
import { useSession } from '@/state/session';
import { resolveDigits } from '@/lib/format';

const SIZE = { hero: 'hero', xl: 'amount-xl', l: 'amount-l', figure: 'figure', m: 'amount', meta: 'meta' } as const;
// heroSize/centsSize: the flat hero on the sky sets 52/30 (46 when negative), the card hero 52/28.
export function MoneyText({ cents, size = 'm', sign = 'auto', whole, color, strike, testID, heroSize, centsSize = 28 }: { cents: number; size?: keyof typeof SIZE; sign?: 'none' | 'plus' | 'auto'; whole?: boolean; color?: string; strike?: boolean; testID?: string; heroSize?: number; centsSize?: number }) {
  // The owner's digits choice re-renders the amount (formatCents reads it); Arabic-Indic figures take the Arabic face, as
  // Txt. Performance A: one subscription for both.
  const [lang, arabDigits] = useSession(useShallow((s) => [s.lang, resolveDigits(s.lang, s.digits) === 'arab'] as const));
  const { color: c } = useTheme();
  if (size === 'hero' && !whole) {
    // The cents smaller; in Arabic the currency word follows them. ONE paragraph with the cents nested in it, as the
    // prototype's localizeHero ("€ 412,<span class=cents>30</span>"): two sibling texts would each be ordered by bidi on
    // their own, and Arabic showed "٤١٢٫يورو ٣٠" (review C1). The text in reading order is formatCents' own, marks included.
    const { euros, cents: cc } = splitCents(cents, { lang, sign });
    return (
      <LtrText testID={testID} {...onOneLine()} style="hero" color={color ?? c['on-brand']} textStyle={heroSize ? { fontSize: heroSize } : undefined}>
        {euros}
        <Text testID={testID && `${testID}-cents`} style={{ fontSize: centsSize, fontFamily: fontFamily(lang, '500', 'display', !arabDigits) }}>{cc}</Text>
      </LtrText>
    );
  }
  return <LtrText testID={testID} {...onOneLine()} style={SIZE[size]} color={color} textStyle={{ direction: 'ltr', ...(strike && { textDecorationLine: 'line-through' as const }) }}>{formatCents(cents, { lang, sign, whole })}</LtrText>;
}
