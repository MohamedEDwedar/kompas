import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Card } from './Card';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { formatCents } from '@/lib/money';
import { formatCount } from '@/lib/money';

// prototype/parts/areas/money-screens.html (the instalment card, data-component PurchasePlan): a pay-later order's instalment card, shown on ReceiptDetail
// (frame receipt-detail-paylater). A plain presentational component fed formatted strings by the screen; one part reads "Pay later".
export function PurchasePlan({ installments, perInstallmentCents, nextDateLabel, orderNumber }: {
  installments: number;
  perInstallmentCents: number;
  nextDateLabel: string;
  orderNumber: string;
}) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const rows: [string, string, boolean?][] = [
    [installments === 1 ? t('pay-later', lang) : t('pay-in-3-parts', lang), installments === 1 ? formatCents(perInstallmentCents, { lang }) : `${formatCount(installments, { lang })} × ${formatCents(perInstallmentCents, { lang })}`, true],
    [t('next-instalment', lang), nextDateLabel],
    [t('order-number', lang), orderNumber],
  ];
  // prototype/parts/areas/money-screens.html (instalment card) `padding:12px 16px` on the card, rows stacked with no
  // gap between them (each is separated only by its own border) — task-9 fix-round-4: `paddingVertical:
  // 10` + a `gap:2` between rows happened to add back up to the same total height, but left every row
  // after the first sitting a little lower than the reference, worst by the last row.
  return (
    <Card padded={false} style={{ marginTop: 20, paddingHorizontal: 16, paddingVertical: 12 }}>
      {rows.map(([label, value, bold], i) => (
        // prototype/parts/areas/money-screens.html (instalment card) — plain `.kv` (min-height 32px); the 40px
        // `.figures .kv` variant is scoped to the hero figures block, not this card (task-9 fix-round-4:
        // 40 here made all three rows, and everything below the card, 24px too tall).
        <View key={label} style={[{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 32 }, i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined]}>
          {/* prototype/parts/areas/money-screens.html (instalment card) wraps the bold row's label in a `b` element, but
              `.kv .k b` sets font-weight back to 400 and only bumps colour + font-size — task-9
              fix-round-4: `weight="600"` here rendered it genuinely bold, which the reference never does. */}
          <Txt style={bold ? 'body' : 'meta'} color={bold ? color.ink : color['ink-2']}>{label}</Txt>
          <LtrText style={bold ? 'amount' : 'meta'} color={bold ? color.ink : color['ink-2']}>{value}</LtrText>
        </View>
      ))}
    </Card>
  );
}
