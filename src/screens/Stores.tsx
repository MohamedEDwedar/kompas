import { useCallback, useMemo, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { FlatList, View, type ListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SearchField } from '@/components/SearchField';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { StoreRow, storeRowHeight, type StoreRowView } from '@/components/StoreRow';
import { Txt } from '@/components/primitives/Txt';
import { CardBackdrop, CARD_PAD } from '@/components/CardBackdrop';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useStores, type StoreSort } from '@/hooks/useStores';
import { t } from '@/i18n';

// prototype/parts/4b-extra-screens.html Screen/Stores and Screen/Stores-Empty (stores spec §3.1). The title, the search
// field and the sort chips, then one card of StoreRows. The list is virtualised (FlatList, stable keys, rows of one fixed
// height, memoised), so the card is drawn once behind the rows (CardBackdrop) instead of around them. A search with no
// hit says so with one button; with no transactions at all, the one line and the Add a source button.
const SORTS: { key: StoreSort; label: string }[] = [{ key: 'spend', label: 'spending' }, { key: 'recent', label: 'recent' }, { key: 'az', label: 'a-z' }];

export function Stores() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const [sort, setSort] = useState<StoreSort>('spend');
  const [query, setQuery] = useState('');
  const rows = useStores(sort, query);
  const open = useCallback((href: Href) => router.push(href), [router]);
  // Inside the card's own 16 px side padding, so a row's separator spans the card's content, as `.list > * + *`.
  const renderItem: ListRenderItem<StoreRowView> = useCallback(({ item, index }) => <View style={{ paddingHorizontal: 16 }}><StoreRow row={item} first={index === 0} onOpen={open} /></View>, [open]);

  const empty = state === 'empty' || (rows?.length === 0 && !query);
  const count = rows?.length ?? 0;
  const header = useMemo(() => (
    <View>
      <Txt style="title" textStyle={{ marginTop: 4 }}>{t('shops', lang)}</Txt>
      {!empty && (
        <>
          <View style={{ marginTop: 12 }}><SearchField value={query} onChange={setQuery} placeholder={t('search-a-shop', lang)} /></View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {SORTS.map((s) => <Chip key={s.key} variant="filter" label={t(s.label, lang)} pressed={sort === s.key} onPress={() => setSort(s.key)} />)}
          </View>
          {count > 0 && <CardBackdrop height={2 * CARD_PAD + count * storeRowHeight()} />}
        </>
      )}
    </View>
  ), [lang, empty, query, sort, count]);

  return (
    <View testID={empty ? 'screen-stores-empty' : 'screen-stores'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('shopping', lang), onPress: () => goBack(router, '/shopping') }} />
      {empty ? (
        <View style={{ paddingHorizontal: space.screen }}>
          {header}
          <EmptyState icon="store" text={t('no-transactions-yet-2', lang)} action={{ label: t('add-a-source', lang), onPress: () => router.push('/settings/sources') }} screen />
        </View>
      ) : (
        <FlatList
          data={rows ?? []}
          keyExtractor={keyOf}
          renderItem={renderItem}
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={header}
          ListEmptyComponent={rows && query ? <EmptyState icon="search" text={t('no-shop-found', lang)} action={{ label: t('clear-search', lang), onPress: () => setQuery('') }} /> : null}
          ListFooterComponent={<View style={{ height: CARD_PAD }} />}
          contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}
          keyboardShouldPersistTaps="handled"
        />
      )}
    </View>
  );
}

const keyOf = (r: StoreRowView) => r.key;

