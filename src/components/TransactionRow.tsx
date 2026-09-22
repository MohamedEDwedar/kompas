import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { MoneyText } from './MoneyText';
import { useTheme } from '@/lib/theme';
import { t } from '@/i18n';
import { fixedCostLabel } from '@/i18n/compose';

export interface TxRowModel {
  id: number;
  kind: 'transaction' | 'purchase';
  name: string;
  merchantKey: string;
  // Lowercased "name + raw bank description" (Transactions' search field promises "shop or
  // description" — task-9-fix-round-1). Computed once in mapTxRow rather than per-keystroke.
  searchHaystack: string;
  initials: string;
  categoryKey: string | null;
  categoryLabel: string | null;
  commitmentLabel: string | null;
  amountCents: number;
  income: boolean;
  dateLabel: string;
  hasReceipt: boolean;
  receiptId: number | null;
  needsReview: boolean;
  pending: boolean;
  mail: boolean;
  refunded: boolean;
  klarnaPlan: string | null;
  accountShort: string | null;
}

export function TransactionRow({ tx, onPress, hideDate }: { tx: TxRowModel; onPress: () => void; hideDate?: boolean }) {
  const { color, size } = useTheme();
  const mainColor = tx.pending ? color['ink-2'] : color.ink;
  return (
    <Press onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <Avatar initials={tx.initials} categoryKey={tx.categoryKey} income={tx.income} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" color={mainColor} numberOfLines={1} textStyle={{ flexShrink: 1 }}>{tx.name}</Txt>
          {tx.hasReceipt && <Icon name="receipt" size={16} color={color['ink-2']} />}
          {tx.needsReview && <Chip label="?" sm />}
        </View>
        {/* prototype/parts/1-head.html:222 `.row .main .l2{display:flex;...}` has no `flex-wrap` (default
            nowrap) — chips keep their own size (task-9 fix-round-4: `flexWrap:'wrap'` let them reflow
            onto a second line instead; only the trailing Klarna instalment text below shrinks to wrap,
            matching a plain-CSS flex row where every item but that last one is a fixed-size badge). */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'nowrap', marginTop: 2 }}>
          {/* prototype/parts/7-js.html txRow(): the day is only in `l2` when the caller merges its own
              group's `d` in (Today's mixed preview); the dedicated Transactions list already has a
              per-day header, so its own rows never repeat the date (hideDate, Task 9). */}
          {!hideDate && <Txt style="meta" color={color['ink-2']}>{tx.dateLabel}</Txt>}
          {tx.commitmentLabel ? (
            <Txt style="meta" color={color['ink-2']}>{fixedCostLabel(tx.commitmentLabel)}</Txt>
          ) : tx.categoryLabel && tx.categoryKey ? (
            <Chip label={tx.categoryLabel} variant="category" categoryKey={tx.categoryKey} sm />
          ) : null}
          {tx.pending ? (
            <>
              <Chip label={t('e-mail')} sm />
              <Chip label={t('in-afwachting')} variant="status" status="tight" sm />
            </>
          ) : tx.mail ? (
            <Chip label={t('e-mail')} sm />
          ) : null}
          {tx.klarnaPlan && <Chip label="Klarna" variant="category" categoryKey="openstaand" sm />}
        </View>
        {/* prototype/parts/1-head.html `.row .main .l3` (task-12e): the plan text gets its own line
            under the chips instead of trailing them in the nowrap `l2` row — Yoga has no min-content
            floor, so a shrinking trailing Text there collapsed to near-0 width on native (task-12e brief). */}
        {tx.klarnaPlan && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{tx.klarnaPlan}</Txt>}
      </View>
      <MoneyText cents={tx.amountCents} size="m" sign={tx.income ? 'plus' : 'none'} color={tx.pending ? mainColor : undefined} />
    </Press>
  );
}
