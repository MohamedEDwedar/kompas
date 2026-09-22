import { MoneyText } from './MoneyText';
import { KvRow } from './KvRow';
import { List } from './List';
import { useTheme } from '@/lib/theme';

// prototype/parts/5-sheets.html:73-77 / 4b-extra-screens.html:177-182 "Gezien" card: a `List card` of
// `.kv` rows, min-height 44, date in `.t-meta.ink-2`, the amount as `.t-amount` (MoneyText size m).
export function SeenList({ rows }: { rows: { date: string; cents: number; muted?: boolean }[] }) {
  const { color } = useTheme();
  return (
    <List card>
      {rows.map((r, i) => (
        <KvRow key={i} minHeight={44} k={r.date} v={<MoneyText cents={r.cents} size="m" color={r.muted ? color['ink-2'] : undefined} />} />
      ))}
    </List>
  );
}
