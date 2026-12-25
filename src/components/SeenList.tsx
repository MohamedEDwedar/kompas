import { MoneyText } from './MoneyText';
import { KvRow } from './KvRow';
import { List } from './List';
import { useTheme } from '@/lib/theme';

// prototype/parts/areas/plan-screens.html "Seen" card (income sources): a `List card` of `.kv`
// rows, each given an explicit min-height 44, date in `.t-meta.ink-2`, the amount as `.t-amount`
// (MoneyText size m). NB: Sheet/CandidateEdit's own "Gezien" list (prototype/parts/areas/plan-sheets.html Sheet/CandidateEdit)
// is a visually different, plainer shape — no card, default `.kv{min-height:32px}`, amount at the
// lighter `.money`-inherited 14px size, not this one — task-3 (CandidateEdit.tsx) builds that one
// directly with List/KvRow rather than overloading this component for a shape it doesn't share.
// `income`: money in, with the "+" of the frame.
export function SeenList({ rows, income }: { rows: { date: string; cents: number; muted?: boolean }[]; income?: boolean }) {
  const { color } = useTheme();
  return (
    <List card>
      {rows.map((r, i) => (
        <KvRow key={i} minHeight={44} k={r.date} v={<MoneyText cents={r.cents} size="m" sign={income ? 'plus' : undefined} color={r.muted ? color['ink-2'] : undefined} />} />
      ))}
    </List>
  );
}
