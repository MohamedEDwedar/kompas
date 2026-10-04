import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { RowChevron } from './Icon';
import { Card } from './Card';
import { Tile } from './Tile';
import { useTheme, categoryColor } from '@/lib/theme';

export function ReviewCard({ title, sub, onPress }: { title: string; sub: string; onPress: () => void }) {
  const { color } = useTheme();
  return (
    <Press onPress={onPress}>
      <Card padded={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
        <Tile icon="check" color={categoryColor(CATEGORY_KEY.savings)} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="500">{title}</Txt>
          <Txt style="meta" color={color['ink-2']}>{sub}</Txt>
        </View>
        <RowChevron />
      </Card>
    </Press>
  );
}
