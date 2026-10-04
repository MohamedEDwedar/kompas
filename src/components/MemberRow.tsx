import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { RowChevron } from './Icon';
import { Chip } from './Chip';
import { MemberAvatar } from './MemberAvatar';
import { useTheme } from '@/lib/theme';

// data-component MemberRow (4d-shopping-sharing-screens.html): a two-line row with the member's avatar in place of a tile,
// the "you" chip on the owner's own row, "this phone" or "last seen …" under the name.
export function MemberRow({ name, hue, chip, sub, onPress }: { name: string; hue: string; chip?: string; sub: string; onPress: () => void }) {
  const { color, size } = useTheme();
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={[name, chip, sub].filter(Boolean).join(', ')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
        <MemberAvatar name={name} hue={hue} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{name}</Txt>
            {chip ? <Chip sm label={chip} /> : null}
          </View>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</Txt>
        </View>
        <RowChevron />
      </View>
    </Press>
  );
}
