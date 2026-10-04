import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { List } from '../List';
import { PickRow } from '../PickRow';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useClock } from '@/lib/clock';
import { formatDay, monthName } from '@/lib/dates';
import { currentDigits } from '@/lib/money';
import { toDigits } from '@/lib/format';
import { periodRange, type TxPeriod } from '@/engine/cycle';
import { t } from '@/i18n';
import { amsterdamYearMonth, monthlyOn } from '@/lib/dateMath';

export interface TxFilterOption { key: string; label: string; sub?: string }

const PERIODS: { key: TxPeriod; id: string; dated?: boolean }[] = [
  { key: 'this', id: 'this-period', dated: true },
  { key: 'last', id: 'last-period', dated: true },
  { key: 'months3', id: 'last-3-months' },
  { key: 'year', id: 'this-year' },
  { key: 'all', id: 'everything' },
];
/** The Period chip's choices; this and last period name their days ("24 Aug – 23 Sep"). */
export function periodOptions(payday: number | null, now: Date, lang: Lang, o: { months?: number } = {}): TxFilterOption[] {
  const base = PERIODS.map((p) => {
    const r = p.dated ? periodRange(p.key, payday, now) : null;
    return { key: p.key, label: t(p.id, lang), sub: r ? `${formatDay(r.from, lang)} – ${formatDay(r.to, lang)}` : undefined };
  });
  // Then the last `months` calendar months by name ("September 2026"), this one first.
  const named = Array.from({ length: o.months ?? 0 }, (_, i) => {
    const [y, m] = amsterdamYearMonth(now);
    const [yy, mm] = monthlyOn(y, m - i, 1).split('-').map(Number);
    return { key: `month:${yy}-${String(mm).padStart(2, '0')}`, label: `${monthName(mm, lang)} ${toDigits(String(yy), currentDigits(lang))}` };
  });
  return [...base, ...named];
}

// prototype/parts/5b-extra-sheets.html Sheet/TxFilter: one pick list per Transactions filter chip; a pick closes the
// sheet. On its own (the visual gate's `?sheet=sh-tx-filter`) it shows the demo's Period choices, Everything ticked.
export function TxFilter({ title, options, selected, onPick }: { title?: string; options?: TxFilterOption[]; selected?: string; onPick?: (key: string) => void } = {}) {
  const lang = useSession((s) => s.lang);
  const now = useClock();
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const rows = options ?? periodOptions(24, now, lang);
  const chosen = selected ?? 'all';
  return (
    <>
      <Txt style="title">{title ?? t('period', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          {rows.map((o) => (
            <PickRow key={o.key} testID={`tx-filter-${o.key}`} selected={o.key === chosen} onPress={() => { onPick?.(o.key); closeSheet(); }}
              title={<Txt weight="500" color={o.key === chosen ? color.brand : color.ink}>{o.label}</Txt>} sub={o.sub} />
          ))}
        </List>
      </View>
    </>
  );
}
