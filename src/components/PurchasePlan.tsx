import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Card } from './Card';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { formatCents } from '@/lib/money';

// prototype/parts/4b-extra-screens.html:117-121 Sheet/PurchasePlan — a pending purchase's Klarna
// instalment card, shown on TransactionDetail's pending-purchase variant (/purchases/[id]). There is
// no `purchases` table yet (fixture.ts's own comment: "Phase 6 moves it"), so this is a plain
// presentational component fed formatted strings by the screen rather than a data-fetching one.
export function PurchasePlan({ installments, perInstallmentCents, nextDateLabel, orderNumber }: {
  installments: number;
  perInstallmentCents: number;
  nextDateLabel: string;
  orderNumber: string;
}) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const rows: [string, string, boolean?][] = [
    [t('betaal-in-3-delen', lang), `${installments} × ${formatCents(perInstallmentCents)}`, true],
    [t('volgende-termijn', lang), nextDateLabel],
    [t('bestelnummer', lang), orderNumber],
  ];
  return (
    <Card padded={false} style={{ marginTop: 20, paddingHorizontal: 16, paddingVertical: 10, gap: 2 }}>
      {rows.map(([label, value, bold], i) => (
        <View key={label} style={[{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 40 }, i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined]}>
          <Txt weight={bold ? '600' : '400'} color={bold ? color.ink : color['ink-2']}>{label}</Txt>
          <LtrText style={bold ? 'amount' : 'meta'} color={bold ? color.ink : color['ink-2']}>{value}</LtrText>
        </View>
      ))}
    </Card>
  );
}
