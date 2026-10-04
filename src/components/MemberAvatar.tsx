import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { View } from 'react-native';
import { Avatar, initials } from './Avatar';
import { useTheme } from '@/lib/theme';

// A household member's colour is a design hue by name: 'brand' or a category key (src/sharing/household.ts COLORS).
// Sheet/ShareMember offers these five, in the prototype's order.
export const MEMBER_HUES = ['vers', 'brand', CATEGORY_KEY.coffee, CATEGORY_KEY.subscriptions, CATEGORY_KEY.clothing] as const;

export function MemberAvatar({ name, hue, tile }: { name: string; hue: string; tile?: boolean }) {
  const { color } = useTheme();
  return hue === 'brand'
    ? <Avatar initials={initials(name)} neutral={color.brand} tile={tile} />
    : <Avatar initials={initials(name)} categoryKey={hue} tile={tile} />;
}

// `.avs`: overlapping avatars, each ringed in the sheet colour (1-head.html:444-446). The ring is a box-shadow there, so it takes
// no room: the wrapper's -2 margins give back the 2 px border, and the second avatar starts 8 px inside the first.
export function AvatarStack({ members }: { members: { name: string; hue: string }[] }) {
  const { color } = useTheme();
  return (
    <View style={{ flexDirection: 'row' }}>
      {members.map((m, i) => (
        <View key={i} style={{ margin: -2, marginStart: i ? -10 : -2, borderRadius: 16, borderWidth: 2, borderColor: color.sheet }}>
          <MemberAvatar name={m.name} hue={m.hue} />
        </View>
      ))}
    </View>
  );
}
