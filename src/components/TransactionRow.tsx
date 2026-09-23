import { useContext } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { MoneyText } from './MoneyText';
import { ListSeparatorContext } from './List';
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
  const separator = useContext(ListSeparatorContext);
  return (
    <Press onPress={onPress} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      <Avatar initials={tx.initials} categoryKey={tx.categoryKey} income={tx.income} neutral={color['ink-3']} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {/* A pending purchase renders like any other row: txRow() (7-js.html:93) adds only its chips. */}
          {/* prototype/parts/1-head.html `.row.refunded .name,.row.refunded .t-amount{text-decoration:line-through}` */}
          <Txt weight="500" color={color.ink} numberOfLines={1} textStyle={{ flexShrink: 1, ...(tx.refunded && { textDecorationLine: 'line-through' as const }) }}>{tx.name}</Txt>
          {/* txRow() (7-js.html:101) uses a plain `svg.i` here: the 20px size-icon default. */}
          {tx.hasReceipt && <Icon name="receipt" color={color['ink-2']} />}
          {tx.needsReview && <Chip label="?" sm />}
        </View>
        {/* prototype/parts/1-head.html:222 `.row .main .l2{...flex-wrap:wrap;column-gap:8px;row-gap:2px}`
            (task-12e fix round 1): chips keep their own size and wrap onto a new line only when the row
            overflows — rows that already fit render unchanged. row-gap:2px matches the l1→l2/l2→l3
            margin-top:2px rhythm rather than the 8px item gap. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, rowGap: 2, marginTop: 2 }}>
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
          {tx.klarnaPlan && <Chip label={t('klarna')} variant="category" categoryKey="openstaand" sm />}
          {/* txRow() (7-js.html): a refunded purchase adds a plain "terugbetaald" chip. */}
          {tx.refunded && <Chip label={t('terugbetaald')} sm />}
        </View>
        {/* prototype/parts/1-head.html `.row .main .l3` (task-12e): the plan text gets its own line
            under the chips instead of trailing them in the nowrap `l2` row — Yoga has no min-content
            floor, so a shrinking trailing Text there collapsed to near-0 width on native (task-12e brief). */}
        {tx.klarnaPlan && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{tx.klarnaPlan}</Txt>}
      </View>
      <MoneyText cents={tx.amountCents} size="m" sign={tx.income ? 'plus' : 'none'} strike={tx.refunded} />
    </Press>
  );
}
// Draws its own List separator (List.tsx ListSeparatorContext): exact border-box row heights.
TransactionRow.ownsSeparator = true;
