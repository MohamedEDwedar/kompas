import { useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { TabSectionList } from '@/components/TabScreen';
import { PeriodPicker } from '@/components/PeriodPicker';
import { ScopeChips } from '@/components/ScopeChips';
import { FigureRow } from '@/components/FigureRow';
import { Segmented } from '@/components/Segmented';
import { RankedRow } from '@/components/RankedRow';
import { Card } from '@/components/Card';
import { KvRow } from '@/components/KvRow';
import { List, ListSlice } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { MoneyText } from '@/components/MoneyText';
import { Txt } from '@/components/primitives/Txt';
import { useTheme, categoryColor } from '@/lib/theme';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { formatPercent } from '@/lib/money';
import { useSession } from '@/state/session';
import { usePeriod } from '@/state/period';
import { useOverlay } from '@/state/overlay';
import { useMoney, type MoneyModel } from '@/hooks/useMoney';
import { useResolvedPeriod } from '@/hooks/useResolvedPeriod';
import { storeHref } from '@/hooks/useStores';
import { productHref } from '@/navigation/productHref';
import { t } from '@/i18n';

type Row =
  | ({ by: 'category' } & MoneyModel['categories'][number])
  | ({ by: 'shop' } & NonNullable<MoneyModel['shops']>[number])
  | ({ by: 'product' } & NonNullable<MoneyModel['products']>[number]);

const LISTS = ['category', 'shop', 'product'] as const;
// By shop and By product count what was bought, so each says it need not match Out.
const NOTES = { shop: 'what-you-bought-at-each-shop-shared-or-not-it-ca', product: 'what-is-on-your-receipts-shared-or-not-it-can-di' } as const;
// Enough for the first screen; a period of real receipts can name hundreds of products.
const FIRST_RENDER = 12;

const keyOf = (r: Row) => (r.by === 'product' ? `${r.categoryKey}:${r.key}` : r.key);

// prototype `money` (Screen/Money): the period, its figures, where it went, and the pages behind it.
export function Insights() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const [by, setBy] = useState(0);
  const list = LISTS[by];
  const { data: model } = useMoney(list);
  // `at`: the chosen period as soon as it is chosen; `model.period` follows when its figures are read.
  const { data: at, sel, prev, next } = useResolvedPeriod();
  const scope = usePeriod((s) => s.scope);
  const setScope = usePeriod((s) => s.setScope);
  const openSheet = useOverlay((s) => s.openSheet);

  if (!model) return null;

  const rows: Row[] = list === 'category' ? model.categories.map((r) => ({ by: list, ...r }))
    : list === 'shop' ? (model.shops ?? []).map((r) => ({ by: list, ...r }))
    : (model.products ?? []).map((r) => ({ by: list, ...r }));
  // By shop and By product are read when first shown: until then the list is not there, which is not an empty one.
  const loading = (list === 'shop' && !model.shops) || (list === 'product' && !model.products);
  const explain = (kind: 'in' | 'out' | 'kept') => () => openSheet('explain', { kind, sel, scope: model.scope });
  const go = (route: string) => router.push(route as Href);
  const category = (key: string) => go(`/money/category/${key}`);
  const f = model.figures;

  const part = (id: string, cents: number) => <KvRow k={t(id, lang)} v={<MoneyText cents={cents} size="meta" />} minHeight={28} />;

  const renderRow = (r: Row) => {
    if (r.by === 'category') {
      return <RankedRow name={r.label} share={r.shareBps == null ? undefined : { fraction: r.shareBps / 10000, label: formatPercent(r.shareBps / 100, { lang }), color: categoryColor(r.key) }} amountCents={r.cents} deltaCents={r.deltaCents} onPress={() => category(r.key)} />;
    }
    if (r.by === 'shop') {
      return <RankedRow name={r.name} avatarInitials={r.badge} avatarKey={r.categoryKey ?? undefined} avatarTile tag={r.categoryKey && r.categoryLabel ? { label: r.categoryLabel, categoryKey: r.categoryKey } : undefined} amountCents={r.cents} deltaCents={r.deltaCents} onPress={() => router.push(storeHref(r.key))} />;
    }
    return <RankedRow name={r.name} tag={{ label: r.categoryLabel, categoryKey: r.categoryKey }} sub={r.buysLabel ?? undefined} amountCents={r.cents} deltaCents={r.deltaCents}
      onPress={() => (r.opensCategory ? category(r.categoryKey) : router.push(productHref(r.key)))} />;
  };

  // `.row .main .l2`: the words a row leads to, a dot between them.
  const words = (ids: string[]) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 6, marginTop: 2 }}>
      {ids.flatMap((id, i) => [
        i > 0 ? <Txt key={`dot-${id}`} style="meta" color={color['ink-2']}>·</Txt> : null,
        <Txt key={id} style="meta" color={color['ink-2']}>{t(id, lang)}</Txt>,
      ])}
    </View>
  );

  const header = (
    <>
      <PeriodPicker label={model.period.label} note={model.period.compareNote} canPrev={at?.canPrev ?? model.period.canPrev} canNext={at?.canNext ?? model.period.canNext} onPrev={prev} onNext={next} onOpen={() => openSheet('period')} />
      {model.household && <ScopeChips value={scope} onChange={setScope} />}
      <View style={{ marginTop: 14 }}>
        <List card autoHeight>
          <FigureRow label={t('in', lang)} cents={f.inCents} delta={model.deltas.in} onPress={explain('in')} />
          <View>
            <FigureRow label={t('out', lang)} cents={f.outCents} delta={model.deltas.out} onPress={explain('out')} />
            <View style={{ paddingBottom: 10 }}>
              {part('fixed', f.outFixedCents)}
              {part('variable', f.outVariableCents)}
            </View>
          </View>
          <View>
            <FigureRow label={t('kept', lang)} cents={f.keptCents} delta={model.deltas.kept} onPress={explain('kept')} />
            <View style={{ paddingBottom: 10 }}>{part('saved-2', f.savedCents)}</View>
          </View>
        </List>
      </View>
      <View style={{ marginTop: 20 }}>
        <Segmented options={[t('by-category', lang), t('by-shop', lang), t('by-product', lang)]} value={by} onChange={setBy} />
      </View>
    </>
  );

  const footer = (
    <>
      {!loading && rows.length === 0 && (
        <Card style={{ marginTop: 12 }}>
          <Txt style="meta" color={color['ink-2']} textStyle={{ paddingVertical: 14 }}>{t('nothing-in-this-period', lang)}</Txt>
        </Card>
      )}
      {list !== 'category' && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 10, marginHorizontal: 4 }}>{t(NOTES[list], lang)}</Txt>}
      <View style={{ marginTop: 24 }}>
        <List card>
          <ListRow two title={t('what-changed', lang)} subNode={words(['leaks', 'rising-2', 'compare'])} tile={{ icon: 'trend', color: categoryColor(CATEGORY_KEY.eatingOut) }} chevron onPress={() => go('/money/changed')} />
          <ListRow two title={t('transactions', lang)} sub={t('your-bank-accounts', lang)} tile={{ icon: 'tx', color: color.brand }} chevron onPress={() => go('/money/transactions')} />
          <ListRow two title={t('receipts', lang)} subNode={words(['shop', 'email', 'scan'])} tile={{ icon: 'receipt', color: categoryColor(CATEGORY_KEY.groceries) }} chevron onPress={() => go('/money/receipts')} />
          <ListRow two title={t('accounts-and-balance', lang)} sub={t('balance-per-account', lang)} tile={{ icon: 'bank', color: categoryColor('vers') }} chevron onPress={() => openSheet('accounts')} />
        </List>
      </View>
    </>
  );

  return (
    <TabSectionList<Row, { data: Row[] }>
      testID="screen-money"
      title={t('money', lang)}
      header={header}
      sections={[{ data: rows }]}
      keyExtractor={keyOf}
      renderItem={({ item, index }) => <ListSlice index={index} count={rows.length} card={{ h: 16, v: 4, marginTop: 12 }}>{renderRow(item)}</ListSlice>}
      ListFooterComponent={footer}
      initialNumToRender={FIRST_RENDER}
    />
  );
}
