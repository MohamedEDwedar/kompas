import { useContext } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { Tile } from './Tile';
import { ListSeparatorContext } from './List';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';

// prototype `.row.two` of SmartSearch (Sheet/AddItem) and ProductPick (Sheet/PickProduct): a tile in the product's colour, its
// name and a second line of parts ("last bought · 9 Sep · AH · 12×"), and, in the pick list, the tick on the chosen one. The
// parts come made (data or words); the row draws them in a wrapping line with the prototype's 8 px gap.
export const ProductRow = Object.assign(function ProductRow({ name, parts, icon, color: tint, selected, onPress, testID, two = true }: {
  name: string; parts: string[]; icon: IconName; color: string; selected?: boolean; onPress: () => void; testID?: string; two?: boolean;
}) {
  const { color, size } = useTheme();
  const separator = useContext(ListSeparatorContext);
  const radio = selected !== undefined;
  return (
    <Press
      testID={testID} onPress={onPress} accessibilityRole={radio ? 'radio' : 'button'} accessibilityState={radio ? { checked: selected } : undefined}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: two ? size['row-2'] : size.row, paddingVertical: 8, width: '100%' }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}
    >
      <Tile icon={icon} color={tint} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{name}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 2, marginTop: 2 }}>
          {parts.map((p, i) => <Txt key={i} style="meta" color={color['ink-2']}>{p}</Txt>)}
        </View>
      </View>
      {radio && <View style={{ width: 24, alignItems: 'center' }}>{selected && <Icon name="check" color={color.brand} />}</View>}
    </Press>
  );
}, { ownsSeparator: true as const });
