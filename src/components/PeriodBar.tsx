import { Card } from './Card';
import { DayBarsChart, SpendHead } from './DayBars';
import { StackBar } from './charts/StackBar';

// kompas-ui-spec.md §4 PeriodBar (24 Sep 2026): the Transactions breakdown card — the DayBars head and
// chart, then the StackBar of the categories with the three biggest as a legend.
export function PeriodBar(p: { valuesCents: number[]; days: number; allowanceCents?: number; startLabel: string; todayLabel: string; endLabel: string; totalCents: number; averageLabel: string; items: { key: string; label: string; cents: number; color: string }[] }) {
  return (
    <Card padded={false} testID="period-bar" style={{ marginTop: 14, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 12 }}>
      <SpendHead totalCents={p.totalCents} averageLabel={p.averageLabel} />
      <DayBarsChart {...p} />
      <StackBar items={p.items} />
    </Card>
  );
}
