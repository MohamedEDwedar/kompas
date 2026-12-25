import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { DataText } from '@/components/primitives/DataText';
import { memo } from 'react';
import { PixelRatio, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Card } from './Card';
import { Chip } from './Chip';
import { KvRow } from './KvRow';
import { MoneyText } from './MoneyText';
import { Tile } from './Tile';
import { ProgressBar } from './charts/ProgressBar';
import type { IconName } from './icons.gen';
import { textEnd } from './Table';
import { useSession } from '@/state/session';
import { largeText } from '@/lib/largeText';
import { useTheme } from '@/lib/theme';

// prototype/parts/4d-shopping-sharing-screens.html `.card.list-card[data-component=ListCard]` (Screen/Lists): a list
// coloured by its rhythm, its name, rhythm chip and period, the planned total, the ticked progress. Every text is made by
// the screen once per data change; the card only draws. The words under the total take 45 % of the card at the most and wrap; when the name then has
// less than 88 px (at the size of the text) beside them, they go under it (ruling S-66), at large text over the whole width: an amount must not break in two.
export interface ListCardView { id: number; name: string; chip: string; period: string; plannedCents: number | null; planned: string; fraction: number; progress: string; ticked: string; /** Without a plan: the total of the cheapest shop found. */ best?: { cents: number; words: string; shop: string } | null; icon: IconName; category: (typeof CATEGORY_KEY)['coffee'] | (typeof CATEGORY_KEY)['delivery'] | 'vers' | (typeof CATEGORY_KEY)['savings'] }

export const ListCard = memo(function ListCard({ v, first, onOpen }: { v: ListCardView; first?: boolean; onOpen: (id: number) => void }) {
  const { color, category } = useTheme();
  const end = { textAlign: textEnd(useSession((s) => s.lang)) };
  const c = category[v.category];
  const found = v.plannedCents == null ? v.best : null; // a plan is what the owner chose; the cheapest shop found is only what a check came to
  const total = v.plannedCents ?? found?.cents;
  // The first card follows a section header: its 10px bottom margin and the card's 12px top margin collapse in CSS.
  return (
    <Press onPress={() => onOpen(v.id)} style={{ width: '100%', marginTop: first ? 2 : 12 }} accessibilityRole="button">
      <Card testID={`list-card-${v.id}`} padded={false} style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        <View testID="list-head" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 12, rowGap: 4 }}>
          <Tile icon={v.icon} color={c} />
          <View testID="list-text" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 88 * PixelRatio.getFontScale(), minWidth: 0 }}>
            <DataText weight="600" numberOfLines={1} testID="list-name">{v.name}</DataText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Chip sm label={v.chip} />
              <Txt style="meta" color={color['ink-2']}>{v.period}</Txt>
            </View>
          </View>
          <View testID="list-total" style={{ maxWidth: largeText() ? '100%' : '45%', flexShrink: 1, marginStart: 'auto', alignItems: 'flex-end' }}>
            {total != null ? <MoneyText cents={total} size="m" /> : <Txt style="amount">–</Txt>}
            <Txt style="small" color={color['ink-2']} textStyle={end}>{found ? found.words : v.planned}</Txt>
            {found ? <DataText style="small" color={color['ink-2']}>{found.shop}</DataText> : null}
          </View>
        </View>
        <ProgressBar fraction={v.fraction} color={c} blend={0.6} />
        <View style={{ marginTop: 6 }}><KvRow metaLabel k={v.progress} v={<Txt style="meta" color={color['ink-2']}>{v.ticked}</Txt>} /></View>
      </Card>
    </Press>
  );
});
