import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { memo, useContext } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { MoneyText } from './MoneyText';
import { LtrText } from './primitives/LtrText';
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
  // Performance A: the display strings mapTxRow makes once per data change ("fixed cost Rent", "−€67.42"); a
  // row built without them (tests, previews) formats in render as before.
  commitmentText?: string | null;
  amountText?: string;
  amountCents: number;
  income: boolean;
  dateLabel: string;
  bookingDate?: string;
  hasReceipt: boolean;
  receiptId: number | null;
  needsReview: boolean;
  pending: boolean;
  mail: boolean;
  refunded: boolean;
  klarnaPlan: string | null;
  // A pay-later purchase's chip, "Pay later · due 5 Oct" (made once per page by mapTxRow); without it a pending row says "pending".
  payLaterText?: string | null;
  accountShort: string | null;
}

// Performance A: memoised — a list re-render (a new page, a filter) leaves the rows it already drew alone. `onPress`
// must be stable (a useCallback in the list) for that; it gets the row back.
function TransactionRowImpl({ tx, onPress, hideDate }: { tx: TxRowModel; onPress: (tx: TxRowModel) => void; hideDate?: boolean }) {
  const { color, size } = useTheme();
  const separator = useContext(ListSeparatorContext);
  return (
    <Press testID={`tx-row-${tx.id}`} onPress={() => onPress(tx)} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      <Avatar initials={tx.initials} categoryKey={tx.categoryKey} income={tx.income} neutral={color['ink-3']} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {/* A pending purchase renders like any other row: txRow() (7-js.html:93) adds only its chips. */}
          {/* prototype/parts/1-head.html `.row.refunded .name,.row.refunded .t-amount{text-decoration:line-through}` */}
          <Txt weight="500" color={color.ink} numberOfLines={1} textStyle={{ flexShrink: 1, ...(tx.refunded && { textDecorationLine: 'line-through' as const }) }}>{tx.name}</Txt>
          {/* txRow() (7-js.html:101) uses a plain `svg.i` here: the 20px size-icon default. */}
          {tx.hasReceipt && <Icon name="receipt" size={16} color={color['ink-3']} />}
          {tx.needsReview && <Chip label="?" variant="review" />}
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
            <Txt style="meta" color={color['ink-2']}>{tx.commitmentText ?? fixedCostLabel(tx.commitmentLabel)}</Txt>
          ) : tx.categoryLabel && tx.categoryKey ? (
            <Chip label={tx.categoryLabel} variant="category" categoryKey={tx.categoryKey} sm />
          ) : null}
          {tx.klarnaPlan && <Chip label={t('klarna')} variant="category" categoryKey={CATEGORY_KEY.outstanding} sm />}
          {tx.pending && <Chip label={tx.payLaterText ?? t('pending')} variant="status" status="tight" sm />}
          {/* txRow() (7-js.html): a refunded purchase adds a plain "terugbetaald" chip. */}
          {tx.refunded && <Chip label={t('refunded')} sm />}
        </View>
        {/* kompas-ui-spec.md §4 TransactionRow (24 Sep 2026): provenance ("via e-mail") and the instalment
            plan share a quiet third line instead of piling chips into l2. */}
        {(tx.mail || tx.pending || tx.klarnaPlan) && (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>
            {[tx.mail || tx.pending ? t('via-e-mail') : null, tx.klarnaPlan].filter(Boolean).join(' · ')}
          </Txt>
        )}
      </View>
      {tx.amountText != null ? (
        <LtrText style="amount" textStyle={{ direction: 'ltr', ...(tx.refunded && { textDecorationLine: 'line-through' as const }) }}>{tx.amountText}</LtrText>
      ) : (
        <MoneyText cents={tx.amountCents} size="m" sign={tx.amountCents > 0 ? 'plus' : 'none'} strike={tx.refunded} />
      )}
    </Press>
  );
}
// Draws its own List separator (List.tsx ListSeparatorContext): exact border-box row heights.
export const TransactionRow = Object.assign(memo(TransactionRowImpl), { ownsSeparator: true as const });
