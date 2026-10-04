import { memo } from 'react';
import type { Href } from 'expo-router';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { RowChevron } from './Icon';
import { Chip } from './Chip';
import { useTheme } from '@/lib/theme';
import type { PurchaseRowView } from '@/hooks/useStoreDetail';

// prototype/parts/7b-extra-js.html purchaseRow() `.row.two[data-component=StorePurchaseRow]`: the day and where Kompas
// heard of the purchase (source chips; "not charged yet" for a receipt or order not on the bank yet), the item count,
// the amount at the end — a refund as an incoming amount in `fine` (stores spec §3.2) — and the chevron when there is
// a screen to open. One fixed height (a virtualised list); every text comes in made (useStoreDetail).
export const PURCHASE_ROW_HEIGHT = 64;

export const StorePurchaseRow = memo(function StorePurchaseRow({ row, first, onOpen }: { row: PurchaseRowView; first: boolean; onOpen: (href: Href) => void }) {
  const { color, size } = useTheme();
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: size['row-2'], paddingVertical: 8, borderTopWidth: first ? 0 : 1, borderTopColor: color.rule }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'hidden' }}>
          <Txt weight="500" numberOfLines={1}>{row.day}</Txt>
          {row.chips.map((c) => <Chip key={c} label={c} sm />)}
        </View>
        {row.items ? <Txt style="meta" color={color['ink-2']} numberOfLines={1} textStyle={{ marginTop: 2 }}>{row.items}</Txt> : null}
      </View>
      <LtrText testID="store-purchase-amount" style="amount" color={row.refund ? color.fine : undefined}>{row.amount}</LtrText>
      {row.href ? <RowChevron /> : null}
    </View>
  );
  return row.href ? <Press testID="store-purchase-row" accessibilityRole="button" onPress={() => onOpen(row.href!)}>{body}</Press> : <View testID="store-purchase-row">{body}</View>;
});
