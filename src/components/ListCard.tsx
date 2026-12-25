import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { DataText } from '@/components/primitives/DataText';
import { memo } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Card } from './Card';
import { Chip } from './Chip';
import { KvRow } from './KvRow';
import { MoneyText } from './MoneyText';
import { Tile } from './Tile';
import { ProgressBar } from './charts/ProgressBar';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';

// prototype/parts/4d-shopping-sharing-screens.html `.card.list-card[data-component=ListCard]` (Screen/Lists): a list
// coloured by its rhythm, its name, rhythm chip and period, the planned total, the ticked progress. Every text is made by
// the screen once per data change; the card only draws.
export interface ListCardView { id: number; name: string; chip: string; period: string; plannedCents: number | null; planned: string; fraction: number; progress: string; ticked: string; /** Without a plan: the total of the cheapest shop found. */ best?: { cents: number; words: string; shop: string } | null; icon: IconName; category: (typeof CATEGORY_KEY)['coffee'] | (typeof CATEGORY_KEY)['delivery'] | 'vers' | (typeof CATEGORY_KEY)['savings'] }

export const ListCard = memo(function ListCard({ v, first, onOpen }: { v: ListCardView; first?: boolean; onOpen: (id: number) => void }) {
  const { color, category } = useTheme();
  const c = category[v.category];
  // The first card follows a section header: its 10px bottom margin and the card's 12px top margin collapse in CSS.
  return (
    <Press onPress={() => onOpen(v.id)} style={{ width: '100%', marginTop: first ? 2 : 12 }} accessibilityRole="button">
      <Card testID={`list-card-${v.id}`} padded={false} style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Tile icon={v.icon} color={c} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <DataText weight="600" numberOfLines={1} testID="list-name">{v.name}</DataText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Chip sm label={v.chip} />
              <Txt style="meta" color={color['ink-2']}>{v.period}</Txt>
            </View>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            {v.plannedCents != null ? <MoneyText cents={v.plannedCents} size="m" /> : <Txt style="amount">–</Txt>}
            <Txt style="small" color={color['ink-2']}>{v.planned}</Txt>
          </View>
        </View>
        <ProgressBar fraction={v.fraction} color={c} blend={0.6} />
        <View style={{ marginTop: 6 }}><KvRow metaLabel k={v.progress} v={<Txt style="meta" color={color['ink-2']}>{v.ticked}</Txt>} /></View>
      </Card>
    </Press>
  );
});
