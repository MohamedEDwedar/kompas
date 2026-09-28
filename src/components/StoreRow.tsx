import { memo } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { Icon, RowChevron } from './Icon';
import type { IconName } from './icons.gen';
import { Avatar } from './Avatar';
import { useTheme } from '@/lib/theme';
import type { PurchaseSource } from '@/services/stores/purchases';

// prototype/parts/7b-extra-js.html storeRow() `.row.two[data-component=StoreRow]`: the store's badge (`.avatar.store`),
// the name as the data has it and "n purchases · last <day>", this period's amount at the end with the sources under
// it (`.store-end`, `.src-icons` 14 px in ink-3), the chevron. Everything it shows is text the hook made once
// (useStores): nothing is formatted or translated here, so a long list re-renders cheaply (AGENTS.md §7).
export const SOURCE_ICON: Record<PurchaseSource, IconName> = { bank: 'bank', app: 'receipt', photo: 'camera', mail: 'inbox', bnpl: 'coins' };
export const SOURCE_LABEL_ID: Record<PurchaseSource, string> = { bank: 'bank', app: 'app', photo: 'photo', mail: 'e-mail-2', bnpl: 'pay-later' };
/** `.row.two`: 64 px, border included. */
export const STORE_ROW_HEIGHT = 64;

export interface StoreRowView {
  key: string;
  /** The route the row opens. */
  href: string;
  name: string;
  badge: string;
  categoryKey: string | null;
  meta: string;
  amount: string;
  sources: { source: PurchaseSource; label: string }[];
}

export const StoreRow = memo(function StoreRow({ row, first, onOpen }: { row: StoreRowView; first: boolean; onOpen: (href: string) => void }) {
  const { color, size } = useTheme();
  return (
    <Press testID="store-row" onPress={() => onOpen(row.href)} accessibilityRole="button">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: size['row-2'], paddingVertical: 8, borderTopWidth: first ? 0 : 1, borderTopColor: color.rule }}>
        <Avatar tile testID="store-badge" initials={row.badge} categoryKey={row.categoryKey} neutral={color['ink-3']} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt testID="store-name" weight="500" numberOfLines={1}>{row.name}</Txt>
          <Txt style="meta" color={color['ink-2']} numberOfLines={1} textStyle={{ marginTop: 2 }}>{row.meta}</Txt>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <LtrText testID="store-amount" style="amount">{row.amount}</LtrText>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {row.sources.map((s) => (
              <View key={s.source} accessible accessibilityRole="image" accessibilityLabel={s.label}>
                <Icon name={SOURCE_ICON[s.source]} size={14} color={color['ink-3']} />
              </View>
            ))}
          </View>
        </View>
        <RowChevron />
      </View>
    </Press>
  );
});
