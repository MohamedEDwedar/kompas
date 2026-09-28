import { View } from 'react-native';
import { LtrText } from './primitives/LtrText';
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
    // The cents smaller; in Arabic the currency word follows them ("٤١٢٫" + "٣٠ يورو").
    const { euros, cents: cc } = splitCents(cents, { lang, sign });
    return (
      <View testID={testID} style={{ flexDirection: 'row', alignItems: 'baseline', direction: 'ltr' }}>
        <LtrText style="hero" color={color ?? c['on-brand']} testID={testID && `${testID}-euros`} textStyle={heroSize ? { fontSize: heroSize } : undefined}>{euros}</LtrText>
        <LtrText style="hero" color={color ?? c['on-brand']} testID={testID && `${testID}-cents`} textStyle={{ fontSize: centsSize, fontFamily: fontFamily(lang, '500', 'display', !arabDigits) }}>{cc}</LtrText>
      </View>
    );
  }
  return <LtrText testID={testID} style={SIZE[size]} color={color} textStyle={{ direction: 'ltr', ...(strike && { textDecorationLine: 'line-through' as const }) }}>{formatCents(cents, { lang, sign, whole })}</LtrText>;
}
