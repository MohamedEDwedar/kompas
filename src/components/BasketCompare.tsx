import { Txt } from './primitives/Txt';
import { Card } from './Card';
import { KvRow } from './KvRow';
import { MoneyText } from './MoneyText';
import { useTheme } from '@/lib/theme';

// prototype/parts/4c-extra-screens.html:15-20 `data-component="BasketCompare"`: intro paragraph then
// one `.kv` row per store: a bold store name plus a small coverage-% note, against the amount.
export function BasketCompare({ intro, rows }: { intro: string; rows: { store: string; coverageLabel: string; cents: number }[] }) {
  const { color } = useTheme();
  return (
    <Card style={{ paddingVertical: 12 }}>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 8 }}>{intro}</Txt>
      {rows.map((r, i) => (
        <KvRow key={i} bold={r.store} k={<Txt style="small">{` ${r.coverageLabel}`}</Txt>} v={<MoneyText cents={r.cents} size="m" />} />
      ))}
    </Card>
  );
}
