import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, View, type SectionListRenderItem } from 'react-native';
import { TabSectionList } from '@/components/TabScreen';
import { SearchField } from '@/components/SearchField';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { ListSlice } from '@/components/List';
import { TransactionRow, type TxRowModel } from '@/components/TransactionRow';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { PeriodBar } from '@/components/PeriodBar';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useAccountList } from '@/hooks/useAccounts';
import { useTransactions } from '@/hooks/useTransactions';
import { useToday } from '@/hooks/useToday';
import { t, trStored } from '@/i18n';
import { tabBadge, nothingFoundFor, perDayAverage, todayLower } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { useDebounced } from '@/lib/useDebounced';

interface DayGroup { label: string; subtotalCents: number; rows: TxRowModel[] }
interface DaySection { key: string; label: string; subtotalCents: number; first: boolean; data: TxRowModel[] }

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

// Performance A: the search waits this long after the last keystroke before it queries (SQL, a page at a time).
export const SEARCH_DEBOUNCE_MS = 250;
// The rows (and day headers) mounted before the first layout: a screenful and a bit. The list mounts the rest as it
// scrolls, and asks for the next page of 150 rows a screen before the end.
const FIRST_RENDER = 16;

// prototype/parts/1-head.html .day-head: 13px/500/ink-2, padding 20 4 8 (first: 8 top). No line-height is set on
// `.day-head` itself, so it inherits `.phone`'s 24px (a length, not a unitless multiplier) rather than scaling with the
// 13px font — task-9 fix-round-4: 18 here made every day-head (and so every row below it) 6px short.
const DayHead = memo(function DayHead({ label, subtotalCents, first }: { label: string; subtotalCents: number; first: boolean }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, paddingTop: first ? 8 : 20, paddingBottom: 8 }}>
      <Txt weight="500" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 24 }}>{label}</Txt>
      {subtotalCents > 0 && <LtrText weight="500" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 24 }}>{formatCents(subtotalCents, { lang, sign: 'none' })}</LtrText>}
    </View>
  );
});

export function Transactions() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { space } = useTheme();
  // Phase 5: outside demo, with more than one account, the Rekening chip steps through them (then all).
  const demo = useSession((s) => s.demo);
  const { data: accountList } = useAccountList();
  const accounts = !demo && (accountList?.length ?? 0) > 1 ? accountList! : [];
  const [accountIdx, setAccountIdx] = useState(-1);
  const account = accountIdx >= 0 ? accounts[accountIdx] : undefined;
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim(), SEARCH_DEBOUNCE_MS);
  const { review } = useLocalSearchParams<{ review?: string }>();
  const [reviewOnly, setReviewOnly] = useState(review === '1');
  // The tab stays mounted, so a later push of /transactions?review=1 must switch the filter on too.
  useEffect(() => { if (review === '1') setReviewOnly(true); }, [review]);

  // The review filter, the account and the search all run in SQL (useTransactions pages them).
  const filters = useMemo(() => ({ ...(account && { accountId: account.id }), ...(reviewOnly && { needsReview: true }), ...(search && { search }) }), [account, reviewOnly, search]);
  const { data: rows, any, reviewCount, hasNextPage, fetchNextPage } = useTransactions(filters);
  // PeriodBar (kompas-ui-spec.md §4): the cycle's day bars and budget spend, from the Today model.
  const { data: today } = useToday();
  const period = today?.cycle && today.daily ? { cycle: today.cycle, daily: today.daily } : null;

  const sections = useMemo<DaySection[]>(() => groupByDay(rows ?? []).map((g, i) => ({ key: `${i}:${g.label}`, label: g.label, subtotalCents: g.subtotalCents, first: i === 0, data: g.rows })), [rows]);

  const openRow = useCallback((tx: TxRowModel) => {
    router.push(tx.kind === 'purchase' ? `/purchases/${tx.id}` : `/transactions/${tx.id}`);
  }, [router]);
  const renderItem = useCallback<SectionListRenderItem<TxRowModel, DaySection>>(({ item, index, section }) => (
    <ListSlice index={index} count={section.data.length}>
      <TransactionRow tx={item} onPress={openRow} hideDate />
    </ListSlice>
  ), [openRow]);
  const renderSectionHeader = useCallback(({ section }: { section: DaySection }) => <DayHead label={section.label} subtotalCents={section.subtotalCents} first={section.first} />, []);

  // Data-driven, not just the demo overlay: a real empty db must not read as "Nothing found for ''".
  const isEmptyDataset = state === 'empty' || any === false || (any === undefined && rows?.length === 0 && !search && !reviewOnly);

  const header = (
    <>
      <SearchField value={query} onChange={setQuery} placeholder={t('search-shop-or-description', lang)} />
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
          <Chip variant="filter" iconEnd="chev-d" label={t('this-period', lang)} />
          <Chip variant="filter" iconEnd="chev-d" label={t('category', lang)} />
          <Chip
            variant="filter"
            iconEnd="chev-d"
            pressed={!!account}
            label={account ? account.short : t('account', lang)}
            onPress={accounts.length ? () => setAccountIdx((i) => (i + 1 < accounts.length ? i + 1 : -1)) : undefined}
          />
          <Chip variant="filter" pressed={reviewOnly} label={tabBadge('To check', reviewCount, lang)} onPress={() => setReviewOnly((v) => !v)} />
        </ScrollView>
      )}
      {isEmptyDataset ? (
        <EmptyState
          icon="tx"
          text={t('no-transactions-yet', lang)}
          action={{ label: t('import-camt', lang), onPress: () => router.push('/settings/import') }}
          screen
        />
      ) : rows === undefined || (sections.length === 0 && hasNextPage) ? null : sections.length === 0 ? (
        <EmptyState icon="search" text={nothingFoundFor(search, lang)} action={{ label: t('clear-search', lang), onPress: () => setQuery('') }} />
      ) : period ? (
        <PeriodBar
          valuesCents={period.daily.valuesCents}
          days={period.cycle.days}
          allowanceCents={period.daily.allowanceCents}
          totalCents={period.daily.totalCents}
          averageLabel={perDayAverage(formatCents(period.daily.averageCents, { lang, whole: true }), lang)}
          startLabel={formatDay(period.cycle.start, lang)}
          todayLabel={todayLower(lang)}
          endLabel={formatDay(period.cycle.end, lang)}
          items={(today?.categories ?? []).map((c) => ({ key: c.categoryKey, label: trStored(c.label, lang), cents: c.spentCents, color: categoryColor(c.categoryKey) }))}
        />
      ) : null}
    </>
  );

  return (
    <TabSectionList<TxRowModel, DaySection>
      testID={state ? `screen-transactions-${state}` : 'screen-transactions'}
      title={t('transactions', lang)}
      header={header}
      sections={isEmptyDataset ? [] : sections}
      keyExtractor={keyOf}
      renderItem={renderItem}
      renderSectionHeader={renderSectionHeader}
      initialNumToRender={FIRST_RENDER}
      maxToRenderPerBatch={FIRST_RENDER}
      windowSize={11}
      onEndReached={fetchNextPage}
    />
  );
}

const keyOf = (tx: TxRowModel) => `${tx.kind}:${tx.id}`;
