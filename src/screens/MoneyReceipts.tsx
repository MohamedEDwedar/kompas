import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { TabSectionList } from '@/components/TabScreen';
import { PeriodPicker } from '@/components/PeriodPicker';
import { SearchField } from '@/components/SearchField';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { ListSlice } from '@/components/List';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Press } from '@/components/primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { goBack } from '@/navigation/goBack';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useReceiptsList, type ReceiptListItem, type ReceiptsFilters } from '@/hooks/useReceiptsList';
import { useResolvedPeriod } from '@/hooks/useResolvedPeriod';
import { t } from '@/i18n';

const SOURCES: [ReceiptsFilters['source'], string][] = [[null, 'all-sources'], ['email', 'email'], ['shop', 'shop'], ['scan', 'scan'], ['hand', 'added-by-hand']];
const LINKED: [boolean | null, string][] = [[null, 'all'], [true, 'linked'], [false, 'not-linked-yet']];
const SEARCH_DELAY_MS = 250;
// The reader matches with LIKE, which refuses a very long pattern.
const SEARCH_MAX = 200;
const FIRST_RENDER = 12;

// prototype `money-receipts` and `money-receipts-empty`: the period's receipts from every source. No Mine / Shared chips.
export function MoneyReceipts() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { space } = useTheme();
  const { data: at, label, prev, next } = useResolvedPeriod();
  const openSheet = useOverlay((s) => s.openSheet);
  const [source, setSource] = useState<ReceiptsFilters['source']>(null);
  const [linked, setLinked] = useState<boolean | null>(null);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, hasNextPage, isFetchingNextPage, isPlaceholderData, fetchNextPage } = useReceiptsList({ source, linked, search });
  const rows = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);

  const filtered = source != null || linked != null || search !== '';
  const nothing = !!data && !isPlaceholderData && rows.length === 0;
  const clear = () => { setSource(null); setLinked(null); setText(''); setSearch(''); };

  const chips = <T,>(options: [T, string][], value: T, pick: (v: T) => void) =>
    options.map(([key, id]) => <Chip key={id} variant="filter" label={t(id, lang)} pressed={key === value} onPress={() => pick(key)} />);

  // An empty period stays empty on screen while the next one is read; a filtered page (also the one still shown after
  // Clear filters) never counts as one.
  const page = data?.pages[0];
  const empty = !!page && rows.length === 0 && !page.filtered && !filtered && text === '';
  const header = (
    <>
      {/* 12 to the picker in the frame, where the margins collapse: 8 here and the picker's own 4. */}
      <Txt style="title" textStyle={{ marginTop: 4, marginBottom: 8 }}>{t('receipts', lang)}</Txt>
      <PeriodPicker label={page?.period ?? label} canPrev={!!at?.canPrev} canNext={!!at?.canNext} onPrev={prev} onNext={next} onOpen={() => openSheet('period')} />
      {!empty && (
        <>
          <View style={{ marginTop: 12 }}>
            <SearchField value={text} onChange={setText} placeholder={t('search-receipts', lang)} label={t('search-receipts', lang)} maxLength={SEARCH_MAX} />
          </View>
          {/* The 6 px above and below keep a chip's 48 px touch target inside the scroll box. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginTop: 6, marginHorizontal: -space.screen }} contentContainerStyle={{ paddingHorizontal: space.screen, paddingVertical: 6, gap: 8 }}>
            {chips(SOURCES, source, setSource)}
          </ScrollView>
          {/* 12 in the frame: the scroll row's own 4 below (.scroll-x) and a margin of 8; 6 of it is the scroll box's padding. */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>{chips(LINKED, linked, setLinked)}</View>
        </>
      )}
    </>
  );

  const footer = empty ? (
    <EmptyState icon="receipt" text={t('no-receipts-in-this-period', lang)} paddingTop={72} action={{ label: t('scan-a-receipt', lang), onPress: () => router.push('/scan') }} />
  ) : nothing ? (
    <EmptyState icon="search" text={t('no-receipts-found', lang)} action={{ label: t('clear-filters', lang), onPress: clear }} />
  ) : null;

  return (
    <TabSectionList<ReceiptListItem, { data: ReceiptListItem[] }>
      testID={state ? `screen-money-receipts-${state}` : 'screen-money-receipts'}
      title={t('receipts', lang)}
      back={{ label: t('money', lang), onPress: () => goBack(router, '/money') }}
      header={header}
      sections={[{ data: rows }]}
      keyExtractor={(r) => String(r.id)}
      renderItem={({ item, index }) => (
        <ListSlice index={index} count={rows.length} card={{ h: 16, v: 4, marginTop: 16 }}>
          <ReceiptRow receipt={item} onPress={() => router.push(`/money/receipts/${item.id}`)} />
        </ListSlice>
      )}
      ListFooterComponent={footer}
      initialNumToRender={FIRST_RENDER}
      keyboardShouldPersistTaps="handled"
      onEndReached={() => { if (hasNextPage && !isFetchingNextPage && !isPlaceholderData) void fetchNextPage(); }}
    />
  );
}

// prototype ReceiptRow (`.row.two`): shop, day and source; the total and whether a bank line carries it.
function ReceiptRow({ receipt: r, onPress }: { receipt: ReceiptListItem; onPress: () => void }) {
  const lang = useSession((s) => s.lang);
  const { color, size } = useTheme();
  const struck = r.refunded ? { textDecorationLine: 'line-through' as const } : undefined;
  return (
    <Press onPress={onPress} style={{ width: '100%' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt weight="500" numberOfLines={1} textStyle={[{ flexShrink: 1 }, struck]}>{r.title}</Txt>
            {r.refunded && <Chip sm label={t('refunded', lang)} />}
          </View>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{`${r.date} · ${r.sourceLabel}`}</Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <LtrText style="amount" textStyle={struck}>{r.amount}</LtrText>
          {/* A chip aligns itself to the start; the wrapper keeps it at the row's end. */}
          <View><Chip sm ci={r.linked} icon={r.linked ? 'check' : undefined} label={t(r.linked ? 'linked' : 'not-linked-yet', lang)} /></View>
        </View>
      </View>
    </Press>
  );
}
