import { memo } from 'react';
import { DataText } from '@/components/primitives/DataText';
import type { Href } from 'expo-router';
import { PixelRatio, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { Icon, RowChevron } from './Icon';
import type { IconName } from './icons.gen';
import { Avatar } from './Avatar';
import { useTheme } from '@/lib/theme';
import type { PurchaseSource } from '@/services/stores/purchases';

// prototype/parts/7b-extra-js.html storeRow() `.row.two[data-component=StoreRow]`: the store's badge (`.avatar.store`) and
// one column of three lines: the name as the data has it with the all-time amount at its end, "n transactions · last <day>",
// then this period's amount ("—" when nothing) with the sources the store has at its end (`.src-icons` 14 px in ink-3);
// the chevron. Everything it shows is text the hook made once (useStores): nothing is formatted or translated here, so
// a long list re-renders cheaply (AGENTS.md §7).
export const SOURCE_ICON: Record<PurchaseSource, IconName> = { bank: 'bank', app: 'receipt', photo: 'camera', mail: 'inbox', bnpl: 'coins' };
export const SOURCE_LABEL_ID: Record<PurchaseSource, string> = { bank: 'bank', app: 'app', photo: 'photo', mail: 'e-mail-2', bnpl: 'outstanding' };
/** The prototype's row, border included (8 + 24 + 22 + 22 + 8 + 1): every row has three lines, so one fixed height (the Stores backdrop counts on it). */
export const STORE_ROW_HEIGHT = 85;
/** The same row under the system font scale: the 17 px of padding and border stay, the three text lines (24 + 22 + 22) grow with it. */
export const storeRowHeight = (fontScale: number = PixelRatio.getFontScale()) => Math.ceil(17 + 68 * Math.max(1, fontScale));

export interface StoreRowView {
  key: string;
  /** The route the row opens. */
  href: Href;
  name: string;
  badge: string;
  categoryKey: string | null;
  meta: string;
  amount: string;
  /** "€ 5,00 this period", or "—" when nothing was spent this period. */
  periodAmount: string;
  sources: { source: PurchaseSource; label: string }[];
}

export const StoreRow = memo(function StoreRow({ row, first, onOpen }: { row: StoreRowView; first: boolean; onOpen: (href: Href) => void }) {
  const { color } = useTheme();
  return (
    <Press testID="store-row" onPress={() => onOpen(row.href)} accessibilityRole="button">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: storeRowHeight(), paddingTop: 8, paddingBottom: first ? 9 : 8, borderTopWidth: first ? 0 : 1, borderTopColor: color.rule }}>
        <Avatar tile testID="store-badge" initials={row.badge} categoryKey={row.categoryKey} neutral={color['ink-3']} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
            <DataText testID="store-name" weight="500" numberOfLines={1} textStyle={{ flexShrink: 1, minWidth: 0 }}>{row.name}</DataText>
            <LtrText testID="store-amount" style="amount" textStyle={{ flexShrink: 0 }}>{row.amount}</LtrText>
          </View>
          <Txt style="meta" color={color['ink-2']} numberOfLines={1} textStyle={{ marginTop: 2 }}>{row.meta}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
            <Txt style="meta" color={color['ink-2']} textStyle={{ flex: 1, minWidth: 0 }} numberOfLines={1}>{row.periodAmount}</Txt>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              {row.sources.map((s) => (
                <View key={s.source} accessible accessibilityRole="image" accessibilityLabel={s.label}>
                  <Icon name={SOURCE_ICON[s.source]} size={14} color={color['ink-3']} />
                </View>
              ))}
            </View>
          </View>
        </View>
        <RowChevron />
      </View>
    </Press>
  );
});
