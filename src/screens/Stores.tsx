import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { FlatList, View, type ListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SearchField } from '@/components/SearchField';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { StoreRow, STORE_ROW_HEIGHT, type StoreRowView } from '@/components/StoreRow';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useSession } from '@/state/session';
import { useStores, type StoreSort } from '@/hooks/useStores';
import { t } from '@/i18n';

// prototype/parts/4b-extra-screens.html Screen/Stores and Screen/Stores-Empty (stores spec §3.1). The title, the search
// field and the sort chips, then one card of StoreRows. The list is virtualised (FlatList, stable keys, rows of one fixed
// height, memoised), so the card is drawn once behind the rows (CardBackdrop) instead of around them. A search with no
// hit says so with one button; with no purchases at all, the one line and the import button.
const SORTS: { key: StoreSort; label: string }[] = [{ key: 'spend', label: 'spending' }, { key: 'recent', label: 'recent' }, { key: 'az', label: 'a-z' }];
const CARD_PAD = 4;

export function Stores() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const [sort, setSort] = useState<StoreSort>('spend');
  const [query, setQuery] = useState('');
  const rows = useStores(sort, query);
  const open = useCallback((href: string) => router.push(href), [router]);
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
          {count > 0 && <CardBackdrop height={2 * CARD_PAD + count * STORE_ROW_HEIGHT} />}
        </>
      )}
    </View>
  ), [lang, empty, query, sort, count]);

  return (
    <View testID={empty ? 'screen-stores-empty' : 'screen-stores'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('today', lang), onPress: () => router.push('/') }} />
      {empty ? (
        <View style={{ paddingHorizontal: space.screen }}>
          {header}
          <EmptyState icon="store" text={t('no-purchases-yet', lang)} action={{ label: t('import-camt', lang), onPress: () => router.push('/settings/import') }} screen />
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

/**
 * `.list.card` behind a virtualised list (margin-top 16, padding 4 16): drawn once at the header's foot, `height` tall,
 * under the rows that follow it. The rows stay flat views, so a long list neither nests them in one card nor draws a
 * card per row.
 */
export function CardBackdrop({ height }: { height: number }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View style={{ marginTop: 16, height: CARD_PAD }}>
      <View pointerEvents="none" testID="card-backdrop" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height, backgroundColor: color.sheet, borderRadius: radius.card }, boxShadow(shadow.card)]} />
    </View>
  );
}
