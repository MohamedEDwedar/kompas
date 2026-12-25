import { useContext } from 'react';
import { View } from 'react-native';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { Icon } from './Icon';
import { MoneyText } from './MoneyText';
import { ListSeparatorContext } from './List';
import { Txt } from './primitives/Txt';
import { DataText } from './primitives/DataText';
import { Press } from './primitives/Pressable';
import type { SubPart } from './ListItemRow';
import type { PriceKind } from '@/engine/priceTypes';
import { useTheme } from '@/lib/theme';
import { storeColorKey } from '@/services/shopping/storeName';
import { SOURCE } from '@/services/shopping/priceText';

// prototype `.row.two[data-component=PriceLine]` (Sheet/ItemPrices): a store's badge and name, its sources, chips and the
// words under them (l3), and the price. `faded`: a product found that is not counted. The words come made by the sheet.
export interface PriceLineView {
  key: string; store: string; sources?: { kind: PriceKind; label: string }[]; name: string; chips?: Extract<SubPart, { chip: string }>[]; nameChip?: Extract<SubPart, { chip: string }>;
  note?: string; l3?: string; cents: number | null; faded?: boolean; dim?: boolean;
  /** A link after the sources ("Change" on a product the owner answered about). */
  action?: { label: string; onPress: () => void };
}

export const PriceLine = Object.assign(function PriceLine({ v }: { v: PriceLineView }) {
  const { color } = useTheme();
  const separator = useContext(ListSeparatorContext);
  const chip = (c: Extract<SubPart, { chip: string }>) => <Chip key={c.chip} sm ci={!!c.icon} icon={c.icon} brand={c.tone === 'brand'} variant={c.tone === 'review' ? 'review' : 'default'} label={c.chip} />;
  return (
    <View testID={`price-${v.key}`} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, opacity: v.faded ? 0.55 : 1 }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      <Avatar tile initials={v.name.charAt(0).toUpperCase()} categoryKey={storeColorKey(v.store)} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <DataText weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{v.name}</DataText>
          {v.nameChip ? chip(v.nameChip) : null}
        </View>
        {(v.sources?.length || v.chips?.length || v.note || v.action) ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
            {v.sources?.length ? <View style={{ flexDirection: 'row', gap: 4 }}>{v.sources.map((x) => <View key={x.kind} accessible accessibilityRole="image" accessibilityLabel={x.label}><Icon name={SOURCE[x.kind].icon} size={14} color={color['ink-3']} /></View>)}</View> : null}
            {v.chips?.map(chip)}
            {v.note ? <Txt style="meta" color={color['ink-2']}>{v.note}</Txt> : null}
            {v.action ? <Press onPress={v.action.onPress} hitSlop={14} accessibilityRole="link"><Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{v.action.label}</Txt></Press> : null}
          </View>
        ) : null}
        {v.l3 ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{v.l3}</Txt> : null}
      </View>
      {v.cents == null ? <Txt style="amount" color={color['ink-2']}>–</Txt> : <MoneyText cents={v.cents} size="m" color={v.dim ? color['ink-2'] : undefined} />}
    </View>
  );
}, { ownsSeparator: true as const });
