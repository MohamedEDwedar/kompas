import { View } from 'react-native';
import { LtrText } from './primitives/LtrText';
import { formatCents, splitCents, signPrefix } from '@/lib/money';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';

const SIZE = { hero: 'hero', l: 'amount-l', m: 'amount', meta: 'meta' } as const;
export function MoneyText({ cents, size = 'm', sign = 'auto', whole, color, strike, testID }: { cents: number; size?: keyof typeof SIZE; sign?: 'none' | 'plus' | 'auto'; whole?: boolean; color?: string; strike?: boolean; testID?: string }) {
  const lang = useSession((s) => s.lang);
  const { color: c } = useTheme();
  if (size === 'hero' && !whole) {
    const { euros, cents: cc } = splitCents(cents);
    const neg = signPrefix(cents, sign);
    return (
      <View testID={testID} style={{ flexDirection: 'row', alignItems: 'baseline', direction: 'ltr' }}>
        <LtrText style="hero" color={color ?? c['on-brand']} testID={testID && `${testID}-euros`}>{neg + euros}</LtrText>
        <LtrText style="hero" color={color ?? c['on-brand']} testID={testID && `${testID}-cents`} textStyle={{ fontSize: 28, fontFamily: fontFamily(lang, '500', 'display', true) }}>{cc}</LtrText>
      </View>
    );
  }
  return <LtrText testID={testID} style={SIZE[size]} color={color} textStyle={{ direction: 'ltr', ...(strike && { textDecorationLine: 'line-through' as const }) }}>{formatCents(cents, { sign, whole })}</LtrText>;
}
