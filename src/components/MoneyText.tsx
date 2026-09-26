import { View } from 'react-native';
import { LtrText } from './primitives/LtrText';
import { formatCents, splitCents, signPrefix } from '@/lib/money';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';

const SIZE = { hero: 'hero', xl: 'amount-xl', l: 'amount-l', figure: 'figure', m: 'amount', meta: 'meta' } as const;
// heroSize/centsSize: the flat hero on the sky sets 52/30 (46 when negative), the card hero 52/28.
export function MoneyText({ cents, size = 'm', sign = 'auto', whole, color, strike, testID, heroSize, centsSize = 28 }: { cents: number; size?: keyof typeof SIZE; sign?: 'none' | 'plus' | 'auto'; whole?: boolean; color?: string; strike?: boolean; testID?: string; heroSize?: number; centsSize?: number }) {
  const lang = useSession((s) => s.lang);
  const { color: c } = useTheme();
  if (size === 'hero' && !whole) {
    const { euros, cents: cc } = splitCents(cents);
    const neg = signPrefix(cents, sign);
    return (
      <View testID={testID} style={{ flexDirection: 'row', alignItems: 'baseline', direction: 'ltr' }}>
        <LtrText style="hero" color={color ?? c['on-brand']} testID={testID && `${testID}-euros`} textStyle={heroSize ? { fontSize: heroSize } : undefined}>{neg + euros}</LtrText>
        <LtrText style="hero" color={color ?? c['on-brand']} testID={testID && `${testID}-cents`} textStyle={{ fontSize: centsSize, fontFamily: fontFamily(lang, '500', 'display', true) }}>{cc}</LtrText>
      </View>
    );
  }
  return <LtrText testID={testID} style={SIZE[size]} color={color} textStyle={{ direction: 'ltr', ...(strike && { textDecorationLine: 'line-through' as const }) }}>{formatCents(cents, { sign, whole })}</LtrText>;
}
