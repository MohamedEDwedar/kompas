import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { TabScreen } from '@/components/TabScreen';
import { SearchField } from '@/components/SearchField';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { List } from '@/components/List';
import { TransactionRow, type TxRowModel } from '@/components/TransactionRow';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { PeriodBar } from '@/components/PeriodBar';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useAccountList } from '@/hooks/useAccounts';
import { useTransactions } from '@/hooks/useTransactions';
import { useToday } from '@/hooks/useToday';
import { t, tr } from '@/i18n';
import { tabBadge, nothingFoundFor, perDayAverage, todayLower } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';

interface DayGroup { label: string; subtotalCents: number; rows: TxRowModel[] }

// Consecutive rows sharing a rendered day label (relativeDay/formatDay) form one group — the underlying
// query is already booking-date descending, so same-day rows are always contiguous. Subtotal is the sum
// of that day's debits only (prototype/parts/7-js.html's TX array's own `sub` values), shown via MoneyText
// only when non-zero (task-9-brief.md: "empty when 0").
export function groupByDay(rows: TxRowModel[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && last.label === r.dateLabel) last.rows.push(r);
    else groups.push({ label: r.dateLabel, subtotalCents: 0, rows: [r] });
  }
  for (const g of groups) g.subtotalCents = g.rows.reduce((a, r) => (r.amountCents < 0 ? a - r.amountCents : a), 0);
  return groups;
}

// The list's two filters. "Te controleren" keeps exactly the rows flagged `needs_review` — the same flag
// the "?" chip shows and listTransactions({ needsReview }) filters on — which is what Weekly review's
// "N transacties zonder categorie" cleanup link opens (/transactions?review=1, closeout #41).
/** Phase 9 (§19): the first `budget` rows, whole days first; only the last day may be cut. */
export function sliceGroups(groups: DayGroup[], budget: number): DayGroup[] {
  const out: DayGroup[] = [];
  let left = budget;
  for (const g of groups) {
    if (left <= 0) break;
    out.push(g.rows.length <= left ? g : { ...g, rows: g.rows.slice(0, left) });
    left -= g.rows.length;
  }
  return out;
}
const SLICE = 100;

export function filterRows(rows: TxRowModel[], query: string, reviewOnly: boolean): TxRowModel[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => (!reviewOnly || r.needsReview) && (!q || r.searchHaystack.includes(q)));
}

export function Transactions() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  // Phase 5: outside demo, with more than one account, the Rekening chip steps through them (then all).
  const demo = useSession((s) => s.demo);
  const { data: accountList } = useAccountList();
  const accounts = !demo && (accountList?.length ?? 0) > 1 ? accountList! : [];
  const [accountIdx, setAccountIdx] = useState(-1);
  const account = accountIdx >= 0 ? accounts[accountIdx] : undefined;
  const { data: rows } = useTransactions(account ? { accountId: account.id } : {});
  // PeriodBar (kompas-ui-spec.md §4): the cycle's day bars and budget spend, from the Today model.
  const { data: today } = useToday();
  const period = today?.cycle && today.daily ? { cycle: today.cycle, daily: today.daily } : null;
  const [query, setQuery] = useState('');
  const { review } = useLocalSearchParams<{ review?: string }>();
  const [reviewOnly, setReviewOnly] = useState(review === '1');
  // The tab stays mounted, so a later push of /transactions?review=1 must switch the filter on too.
  useEffect(() => { if (review === '1') setReviewOnly(true); }, [review]);

  const reviewCount = useMemo(() => (rows ?? []).filter((r) => r.needsReview).length, [rows]);

  const filtered = useMemo(() => filterRows(rows ?? [], query, reviewOnly), [rows, query, reviewOnly]);

  const allGroups = useMemo(() => groupByDay(filtered), [filtered]);
  // Phase 9: every row is loaded (search and the review count need them all) but only a slice is drawn.
  const [shown, setShown] = useState(SLICE);
  useEffect(() => setShown(SLICE), [query, reviewOnly, accountIdx]);
  const groups = useMemo(() => sliceGroups(allGroups, shown), [allGroups, shown]);
  const more = shown < filtered.length ? () => setShown((n) => n + SLICE) : undefined;

  function openRow(tx: TxRowModel) {
    router.push(tx.kind === 'purchase' ? `/purchases/${tx.id}` : `/transactions/${tx.id}`);
  }

  // Data-driven, not just the demo overlay: a real empty db must not read as "Nothing found for ''".
  const isEmptyDataset = state === 'empty' || (rows?.length === 0 && !query);

  return (
    <TabScreen testID={state ? `screen-transactions-${state}` : 'screen-transactions'} title={t('transacties', lang)} onEndReached={more}>
      <SearchField value={query} onChange={setQuery} placeholder={t('zoek-winkel-of-omschrijving', lang)} />
      {!isEmptyDataset && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginTop: 12, marginHorizontal: -space.screen }}
          // prototype/parts/1-head.html:213 `.chips.scroll-x{padding:0 var(--space-screen) 4px}` — the
          // 4px bottom padding is inside the scroll box and adds to its height, so without it every
          // day-head (and the whole list below it) sits 4px too high.
          contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 4, gap: 8 }}
        >
          <Chip variant="filter" iconEnd="chev-d" label={t('deze-periode', lang)} />
          <Chip variant="filter" iconEnd="chev-d" label={t('categorie', lang)} />
          <Chip
            variant="filter"
            iconEnd="chev-d"
            pressed={!!account}
            label={account ? account.short : t('rekening', lang)}
            onPress={accounts.length ? () => setAccountIdx((i) => (i + 1 < accounts.length ? i + 1 : -1)) : undefined}
          />
          <Chip variant="filter" pressed={reviewOnly} label={tabBadge('Te controleren', reviewCount, lang)} onPress={() => setReviewOnly((v) => !v)} />
        </ScrollView>
      )}

      {isEmptyDataset ? (
        <EmptyState
          icon="tx"
          text={t('nog-geen-transacties', lang)}
          action={{ label: t('importeer-camt', lang), onPress: () => router.push('/settings/import') }}
          paddingTop={96}
        />
      ) : rows === undefined ? null : allGroups.length === 0 ? (
        <EmptyState icon="search" text={nothingFoundFor(query, lang)} action={{ label: t('wis-zoekopdracht', lang), onPress: () => setQuery('') }} />
      ) : (
        <>
        {period && (
          <PeriodBar
            valuesCents={period.daily.valuesCents}
            days={period.cycle.days}
            allowanceCents={period.daily.allowanceCents}
            totalCents={period.daily.totalCents}
            averageLabel={perDayAverage(formatCents(period.daily.averageCents, { whole: true }), lang)}
            startLabel={formatDay(period.cycle.start, lang)}
            todayLabel={todayLower(lang)}
            endLabel={formatDay(period.cycle.end, lang)}
            items={(today?.categories ?? []).map((c) => ({ key: c.categoryKey, label: tr(c.label, lang), cents: c.spentCents, color: categoryColor(c.categoryKey) }))}
          />
        )}
        {groups.map((g) => (
          <View key={g.label}>
            {/* prototype/parts/1-head.html .day-head: 13px/500/ink-2, padding 20 4 8 (first: 8
                top). No line-height is set on `.day-head` itself, so it inherits `.phone`'s 24px
                (a length, not a unitless multiplier) rather than scaling with the 13px font — task-9
                fix-round-4: 18 here made every day-head (and so every row below it) 6px short. */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, paddingTop: g === groups[0] ? 8 : 20, paddingBottom: 8 }}>
              <Txt weight="500" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 24 }}>{g.label}</Txt>
              {g.subtotalCents > 0 && <LtrText weight="500" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 24 }}>{formatCents(g.subtotalCents, { sign: 'none' })}</LtrText>}
            </View>
            <List card>
              {g.rows.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} onPress={() => openRow(tx)} hideDate />
              ))}
            </List>
          </View>
        ))}
        </>
      )}
    </TabScreen>
  );
}
