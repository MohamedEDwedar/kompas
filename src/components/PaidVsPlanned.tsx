import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Card } from './Card';
import { KvRow } from './KvRow';
import { MoneyText } from './MoneyText';
import { useTheme } from '@/lib/theme';

// prototype `.card[data-component=PaidVsPlanned]` (Screen/ListDetail-Shopped, -Closed): what was paid against what the plan said.
// Shopping: Paid as the big figure, Planned and the difference, and which receipts paid. Finished: Paid and Planned only.
// The words come made (the screen words them once); the amounts are cents.
export interface PaidVsPlannedView { paid: string; planned: string; difference?: string; from?: string }

export function PaidVsPlanned({ labels, paidCents, plannedCents, differenceCents, from }: { labels: PaidVsPlannedView; paidCents: number; plannedCents: number; differenceCents?: number; from?: string }) {
  const { color } = useTheme();
  const big = differenceCents != null;
  return (
    <Card testID="paid-vs-planned" padded={false} style={{ marginTop: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
      {big ? (
        <>
          <Txt style="kicker" color={color['ink-2']}>{labels.paid}</Txt>
          <MoneyText cents={paidCents} size="xl" />
          <View style={{ marginTop: 4 }}><KvRow k={labels.planned} v={<MoneyText cents={plannedCents} size="m" />} /></View>
          <KvRow k={labels.difference ?? ''} v={<MoneyText cents={differenceCents} size="m" sign="auto" />} />
          {from ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{from}</Txt> : null}
        </>
      ) : (
        <>
          <KvRow k={labels.paid} v={<MoneyText cents={paidCents} size="m" />} />
          <KvRow k={labels.planned} v={<MoneyText cents={plannedCents} size="m" />} />
        </>
      )}
    </Card>
  );
}
