import { memo, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { SectionList, View, type SectionListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { ListSlice, List, ListSeparatorContext } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { ListItemRow, type ItemRowView } from '@/components/ListItemRow';
import { PaidVsPlanned } from '@/components/PaidVsPlanned';
import { StoreAvatarStack, StoreDot } from '@/components/StoreMarks';
import { SuggestList } from '@/components/SuggestList';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { Icon, RowChevron } from '@/components/Icon';
import { MoneyText } from '@/components/MoneyText';
import { Tile } from '@/components/Tile';
import { ProgressBar } from '@/components/charts/ProgressBar';
import { Press } from '@/components/primitives/Pressable';
import { Txt } from '@/components/primitives/Txt';
import { DataText } from '@/components/primitives/DataText';
import { useTheme, categoryColor } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useClock } from '@/lib/clock';
import { amsterdamDay, rawDayMonth } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { storeName } from '@/lib/storeName';
import { useListDetail, useListSuggestions } from '@/hooks/useListDetail';
import type { ItemView } from '@/services/shopping/detail';
import type { Due } from '@/services/shopping/lists';
import { periodLabel } from './Lists';
import { log } from '@/lib/log';
import { aboutEvery, dayLabel, lastBoughtAgo, nameOf } from '@/lib/listText';
import { t, tr, trName } from '@/i18n';

// prototype/parts/4d-shopping-sharing-screens.html Screen/ListDetail (-Empty, -Shopped, -Closed): one list. Open: the add field
// (it opens Sheet/AddItem), what is due again as chips, the stores, the ticked progress, Check prices and the items. Empty:
// the instruction and the "Due again" rows. Once receipts have paid for the planned items: Paid against Planned and the items
// by store, then Finish list. Finished: paid and planned, Use again, the items read-only. Virtualised (SectionList); every
// text is made once per data change. A tick is optimistic: the row flips at once and one statement follows.
type Mode = 'open' | 'shopped' | 'closed';
type Made = () => Promise<number | null>; // eslint-disable-line design
type Head = { kind: 'plain'; text: string } | { kind: 'store'; name: string; cents: number };
type Section = { key: string; head: Head | null; data: ItemView[] };

const SECTION_GAP = 20;

/** The item's second line as parts (the prototype lays each in a flex row with a gap, a literal "·" between). */
function rowView(i: ItemView, mode: Mode, grouped: boolean, lang: Lang): ItemRowView {
  const money = (c: number) => formatCents(c, { lang });
  let sub: ItemRowView['sub'] = [];
  let subChip: string | undefined;
  if (mode === 'closed') sub = [tr(i.checked ? 'bought' : 'not bought', lang)];
  else if (i.plannedCents != null) {
    sub = [tr('planned', lang), { money: money(i.plannedCents) }];
    if (i.paidCents != null && i.paidCents !== i.plannedCents) subChip = tr(i.paidCents > i.plannedCents ? 'paid more' : 'paid less', lang);
  } else if (mode === 'shopped') sub = [tr('not on a receipt', lang)];
  else if (i.lastBought) sub = [tr('last bought', lang), dayLabel(i.lastBought, lang), ...(i.lastStore ? ['·', i.lastStore] : [])];
  const money2 = i.paidCents ?? i.plannedCents;
  const qty = i.qty !== 1 ? `× ${String(i.qty).replace('.', ',')}${i.unit === 'kg' ? ' kg' : i.unit === 'l' ? ' L' : ''}` : undefined;
  return {
    id: i.id, name: nameOf(i, lang), color: i.categoryKey ? categoryColor(i.categoryKey) : null, checked: i.checked, disabled: mode === 'closed',
    always: i.always ? tr('always', lang) : undefined, qty: qty ? tr(qty, lang) : undefined, sub, subChip,
    amountCents: mode === 'closed' || grouped || mode === 'shopped' ? money2 ?? null : undefined,
  };
}

const Header = memo(function Header({ children }: { children: React.ReactNode }) { return <View>{children}</View>; });

function Suggested({ items, onAdd, lang }: { items: Due[]; onAdd: (productId: number) => void; lang: Lang }) {
  const { color, space } = useTheme();
  const byName = useMemo(() => new Map(items.map((s) => [nameOf({ text: s.canonicalName, ...s }, lang), s.productId])), [items, lang]);
  if (!items.length) return null;
  return (
    <>
      <Txt style="small" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('suggested-from-your-buying-rhythm', lang)}</Txt>
      <View style={{ marginHorizontal: -space.screen }}>
        <SuggestList icon="plus" items={[...byName.keys()]} onPress={(n) => { const id = byName.get(n); if (id != null) onAdd(id); }} />
      </View>
    </>
  );
}

// Its own `.list > * + *` border (List.tsx ownsSeparator): the two-line second line grows the row by that 1 px, as in the prototype.
const DueRow = Object.assign(function DueRow({ s, lang, onAdd, onSkip }: { s: Due; lang: Lang; onAdd: (id: number) => void; onSkip: (id: number) => void }) {
  const { color, size } = useTheme();
  const separator = useContext(ListSeparatorContext);
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      <Tile icon={s.categoryKey === 'huishouden' ? 'store' : 'cart'} color={s.categoryKey ? categoryColor(s.categoryKey) : color['ink-2']} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{nameOf({ text: s.canonicalName, ...s }, lang)}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 2, marginTop: 2 }}>
          <Txt style="meta" color={color['ink-2']}>{lastBoughtAgo(s.daysSince, lang)}</Txt>
          <Txt style="meta" color={color['ink-2']}>·</Txt>
          <Txt style="meta" color={color['ink-2']}>{aboutEvery(s.intervalDays, lang)}</Txt>
        </View>
      </View>
      <Button label={t('add', lang)} variant="text" onPress={() => onAdd(s.productId)} />
      <Button label={t('skip', lang)} variant="text" onPress={() => onSkip(s.productId)} />
    </View>
  );
}, { ownsSeparator: true as const });

export function ListDetail({ id }: { id: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const digits = useSession((s) => s.digits);
  const { color, space, shadow } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const showToast = useOverlay((s) => s.showToast);
  const now = useClock();
  const today = amsterdamDay(now);
  const d = useListDetail(id);
  const { model: m, list, items, notFound } = d;
  const suggestions = useListSuggestions(id, m?.mode === 'open');
  const paidCents = m?.paidCents ?? null;
  const plannedCents = m?.plannedCents ?? null;
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (notFound) router.replace('/lists' as Href); }, [notFound, router]);

  const closed = m?.mode === 'closed';
  // Receipts have paid for the planned items (the shopping is done): the frame after shopping.
  const shopped = !closed && paidCents != null && plannedCents != null && !!items && items.every((i) => i.plannedCents == null || i.checked);
  const mode: Mode = closed ? 'closed' : shopped ? 'shopped' : 'open';
  const grouped = !!items && items.some((i) => i.plannedStore != null);

  const sections = useMemo<Section[]>(() => {
    if (!items || !items.length) return [];
    if (closed) return [{ key: 'items', head: { kind: 'plain', text: t('items', lang) }, data: items }];
    if (!grouped) return [{ key: 'tobuy', head: { kind: 'plain', text: t('to-buy', lang) }, data: items }];
    const by = new Map<string, ItemView[]>();
    const none: ItemView[] = [];
    for (const i of items) { if (i.plannedStore) by.set(i.plannedStore, [...(by.get(i.plannedStore) ?? []), i]); else none.push(i); }
    const cents = (xs: ItemView[]) => xs.reduce((a, i) => a + (i.paidCents ?? i.plannedCents ?? 0), 0);
    const stores: Section[] = [...by].map(([store, data]) => ({ key: `store-${store}`, head: { kind: 'store' as const, name: store, cents: cents(data) }, data }))
      .sort((a, b) => (b.head as { cents: number }).cents - (a.head as { cents: number }).cents);
    return [...stores, ...(none.length ? [{ key: 'noprice', head: { kind: 'plain' as const, text: t('no-price', lang) }, data: none }] : [])];
  }, [items, closed, grouped, lang]);

  const views = useMemo(() => new Map((items ?? []).map((i) => [i.id, rowView(i, mode, grouped, lang)])),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [items, mode, grouped, lang, digits]);

  const tick = useCallback((itemId: number) => { d.toggle(itemId).catch(() => showToast(t('couldn-t-save-try-again', lang))); }, [d.toggle, showToast, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const openItem = useCallback((itemId: number) => { if (!closed && list) openSheet('list-item', { listId: list.id, itemId }); }, [closed, list, openSheet]);
  const acceptDue = useCallback((productId: number) => { const due = suggestions.find((x) => x.productId === productId); if (due) d.acceptSuggestion(due).catch(() => showToast(t('couldn-t-save-try-again', lang))); }, [suggestions, d.acceptSuggestion, showToast, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const skipDue = useCallback((productId: number) => { d.skipSuggestion(productId).catch(() => showToast(t('couldn-t-save-try-again', lang))); }, [d.skipSuggestion, showToast, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // One tap, one list: a second tap while the first is writing is ignored.
  const go = useCallback(async (make: Made) => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await make();
      router.push((next != null ? `/lists/${next}` : '/lists') as Href);
    } catch (e) { log.error('listDetail finish/reuse failed', String(e)); showToast(t('couldn-t-save-try-again', lang)); } finally { setBusy(false); }
  }, [busy, router, showToast, lang]);

  const rowCount = useMemo(() => new Map(sections.map((s) => [s.key, s.data.length])), [sections]);
  const indexIn = useMemo(() => new Map(sections.flatMap((s) => s.data.map((i, n) => [`${s.key}:${i.id}`, n] as const))), [sections]);
  const renderItem = useCallback<SectionListRenderItem<ItemView, Section>>(({ item, section }) => {
    const v = views.get(item.id);
    if (!v) return null;
    return (
      <ListSlice index={indexIn.get(`${section.key}:${item.id}`) ?? 0} count={rowCount.get(section.key) ?? 1}>
        <ListItemRow v={v} tickLabel={tr('Tick', lang)} onTick={tick} onOpen={openItem} />
      </ListSlice>
    );
  }, [views, indexIn, rowCount, tick, openItem, lang]);
  const renderSectionHeader = useCallback(({ section }: { section: Section }) => {
    const h = section.head;
    if (!h) return null;
    if (h.kind === 'plain') return <SectionHeader title={h.text} />;
    // the prototype's baseline-aligned store header is 25 px tall
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 25, marginTop: SECTION_GAP, marginBottom: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}><StoreDot name={h.name} /><Txt style="section" numberOfLines={1}>{storeName(h.name)}</Txt></View>
        <MoneyText cents={h.cents} size="m" />
      </View>
    );
  }, []);

  if (!m || !list || !items) return <View testID="screen-list-detail" style={{ flex: 1, backgroundColor: color.paper }}><ScreenHeader back={{ label: t('shopping-list', lang), onPress: () => router.back() }} /></View>;

  const { receipts, done, total } = m;
  const empty = items.length === 0;
  const names = list.storeKeys.map(storeName);
  const period = periodLabel(list, today, lang);
  const diff = paidCents != null && plannedCents != null ? paidCents - plannedCents : 0;
  const from = receipts.length ? tr(`From ${receipts.length} ${receipts.length === 1 ? 'receipt' : 'receipts'}: ${receipts.map((r) => `${r.store} ${rawDayMonth(r.day)}`).join(lang === 'ar' ? '، ' : ', ')}.`, lang) : undefined;

  const header = (
    <Header>
      <DataText block style="title" textStyle={{ marginTop: 4 }}>{trName(list.name, lang)}</DataText>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
        {closed ? <Chip sm ci icon="check" label={t('finished', lang)} /> : <Chip sm ci icon="calendar" label={t(list.rhythm, lang)} />}
        <Txt style="meta" color={color['ink-2']}>{period}</Txt>
        {!closed && <><Txt style="meta" color={color['ink-2']}>·</Txt>
          <Press onPress={() => openSheet('list-settings', { listId: list.id })} accessibilityRole="link"><Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{tr('List settings', lang)}</Txt></Press></>}
      </View>

      {closed && (paidCents != null || plannedCents != null) && (
        <PaidVsPlanned labels={{ paid: tr('Paid', lang), planned: tr('Planned', lang) }} paidCents={paidCents ?? 0} plannedCents={plannedCents ?? 0} />
      )}
      {closed && (
        <>
          <View style={{ marginTop: 16 }}><Button label={t('use-again', lang)} variant="primary" icon="repeat" onPress={() => { void go(d.reuse); }} /></View>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{tr('Copies every item into a new open list with the same rhythm.', lang)}</Txt>
        </>
      )}

      {shopped && (
        <PaidVsPlanned labels={{ paid: tr('Paid', lang), planned: tr('Planned', lang), difference: tr('Difference', lang) }} paidCents={paidCents} plannedCents={plannedCents} differenceCents={diff} from={from} />
      )}

      {!closed && !shopped && (
        <>
          <Press onPress={() => openSheet('add-item', { listId: list.id })} accessibilityRole="button" accessibilityLabel={tr('Add an item', lang)}
            style={[{ marginTop: 16, height: 48, borderRadius: 24, backgroundColor: color.sheet, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }, boxShadow(shadow.card)]}>
            <Icon name="plus" color={color['ink-3']} />
            <Txt color={color['ink-3']} textStyle={{ fontSize: 16, marginStart: 3 }}>{tr('Add an item', lang)}</Txt>
          </Press>
          <Suggested items={suggestions} onAdd={acceptDue} lang={lang} />
          {!empty && <View style={{ marginTop: 8 }}>
            <ListRow title={t('stores', lang)} onPress={() => openSheet('list-stores', { listId: list.id })} right={<><StoreAvatarStack names={names} /><RowChevron /></>} />
          </View>}
          {!empty && <Card padded={false} style={{ marginTop: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
              <Txt style="section">{tr(`${done} of ${total}`, lang)}</Txt>
              <Txt style="meta" color={color['ink-2']}>{t('items-ticked', lang)}</Txt>
            </View>
            <ProgressBar fraction={total ? done / total : 0} />
          </Card>}
          {!empty && <View style={{ marginTop: 16 }}><Button label={tr('Check prices', lang)} variant="secondary" icon="search" /></View>}
        </>
      )}

      {empty && !closed && (
        <>
          <EmptyState icon="list" text={tr('Nothing on this list yet.', lang)} paddingTop={32} action={{ label: tr('Add an item', lang), onPress: () => openSheet('add-item', { listId: list.id }) }} />
          {suggestions.length > 0 && (
            <>
              <SectionHeader title={tr('Due again', lang)} />
              <List card>
                {suggestions.map((s) => <DueRow key={s.productId} s={s} lang={lang} onAdd={acceptDue} onSkip={skipDue} />)}
              </List>
              <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('Suggestions come from what you bought at least 3 times in the last year.', lang)}</Txt>
            </>
          )}
        </>
      )}
    </Header>
  );

  const footer = !closed && !empty && done > 0 ? (
    <View style={{ marginTop: SECTION_GAP }}>
      <Button label={tr('Finish list', lang)} variant="primary" onPress={() => { void go(d.finish); }} />
      {list.rhythm === 'week' && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{tr('Unticked items move to next week. Always-items return.', lang)}</Txt>}
    </View>
  ) : null;

  return (
    <View testID={`screen-list-detail${closed ? '-closed' : shopped ? '-shopped' : empty ? '-empty' : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('shopping-list', lang), onPress: () => (router.canGoBack?.() ? router.back() : router.push('/lists' as Href)) }} />
      <SectionList<ItemView, Section>
        testID="list-items"
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        sections={sections}
        keyExtractor={keyOf}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        initialNumToRender={12}
        windowSize={7}
      />
    </View>
  );
}

const keyOf = (i: ItemView) => String(i.id);
