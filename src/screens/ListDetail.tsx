import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { SectionList, View, type SectionListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { ListSlice, List, ListSeparatorContext } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { ListItemRow, type ItemRowView } from '@/components/ListItemRow';
import { PaidVsPlanned } from '@/components/PaidVsPlanned';
import { StoreAvatarStack, StoreDot } from '@/components/StoreMarks';
import { SuggestList } from '@/components/SuggestList';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { CheckProgress } from '@/components/CheckProgress';
import { PlanSummary, PlanTeaser } from '@/components/PlanCards';
import type { StepItem } from '@/components/Steps';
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
import { amsterdamDay, rawDayMonth, relativeDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { storeLabel } from '@/services/shopping/storeName';
import { useListDetail, useListSuggestions } from '@/hooks/useListDetail';
import { useListPrices, usePriceCheck } from '@/hooks/usePriceCheck';
import { buyingDay } from '@/engine/offers';
import { defaultPlan } from '@/services/shopping/planChoice';
import { planStops, type ItemPrice } from '@/services/shopping/prices';
import { priceStoreOf, sourcesFor } from '@/integrations/prices';
import type { PriceSource } from '@/integrations/prices/types';
import { agreementChip, offerChip, priceDay, sourceIcons, whenLabel } from '@/services/shopping/priceText';
import type { ItemView } from '@/services/shopping/detail';
import type { Due } from '@/services/shopping/lists';
import { listTitle, periodLabel } from '@/services/shopping/listName';
import { log, safeErr } from '@/lib/log';
import { aboutEvery, dayLabel, lastBoughtAgo, nameOf } from '@/lib/listText';
import { verbatim, privateListNote } from '@/i18n/compose';
import { AddField } from '@/components/AddField';
import { markerView } from '@/sharing/markerView';
import { t, tr, trName } from '@/i18n';

// prototype/parts/4d-shopping-sharing-screens.html Screen/ListDetail (-Empty, -Shopped, -Closed): one list. Open: the add field
// (it opens Sheet/AddItem), what is due again as chips, the stores, the ticked progress, Check prices and the items. Empty:
// the instruction and the "Due again" rows. Once receipts have paid for the planned items: Paid against Planned and the items
// by store, then Finish list. Finished: paid and planned, Use again, the items read-only. Virtualised (SectionList); every
// text is made once per data change. A tick is optimistic: the row flips at once and one statement follows.
//
// Check prices (Screen/ListDetail-Checking, -Prices, -Offline, -Plan): the same list drawn by its price phase. `checking` while
// the check runs (progress per store, a spinner on the rows still to price), `prices` once quotes are cached (the cheapest
// store per item, its sources, offer and agreement; a failed source named; the best plan), `offline` when nothing could be
// asked (the old prices, dated), `plan` once a plan is chosen (regrouped by store, subtotals, no-price last).
type Mode = 'open' | 'shopped' | 'closed';
type Phase = 'open' | 'checking' | 'prices' | 'offline' | 'plan';
interface PriceCtx { phase: Phase; prices: ItemPrice | undefined; shoppingDay: string; now: Date; pending: boolean; storeNames?: Record<string, string> }
const PLAN_TITLE = { per_item: 'Cheapest per item', one_store: 'Best single shop', two_stores: 'Best two shops' } as const;
type Made = () => Promise<number | null>; // eslint-disable-line design
type Head = { kind: 'plain'; text: string } | { kind: 'store'; name: string; label: string; cents: number };
type Section = { key: string; head: Head | null; data: ItemView[] };

const SECTION_GAP = 20;

/** The price phases' second line and amount: the cheapest store with its sources, offer and agreement, a spinner, or "no price". */
function priced(i: ItemView, px: PriceCtx, sub: ItemRowView['sub'], amount: number | null | undefined, lang: Lang): { sub: ItemRowView['sub']; amountCents: number | null | undefined } {
  const { phase, prices: p } = px;
  if (phase === 'plan') {
    if (!i.plannedStore) return { sub, amountCents: undefined };
    const at = priceStoreOf(i.plannedStore) ?? i.plannedStore;
    const line = p?.lines.find((l) => l.store === at);
    return { sub: line ? [sourceIcons(line, lang), ...priceDay(line, px.now, lang), ...[offerChip(line, i.qty, px.shoppingDay, lang, i.unit)].filter((c) => c != null)] : [], amountCents: amount };
  }
  const best = p?.best;
  if (!best) return phase === 'checking' && px.pending ? { sub: [{ spin: true }, tr('checking…', lang)], amountCents: undefined } : { sub: [tr('no price', lang)], amountCents: null };
  const day = amsterdamDay(new Date(best.chosen.fetchedAt));
  const parts: ItemRowView['sub'] = [{ store: best.store, label: storeLabel(best.store, px.storeNames) }, sourceIcons(best, lang)];
  const dated = priceDay(best, px.now, lang);
  if (dated.length) parts.push(...dated);
  else if (phase === 'offline' && day !== amsterdamDay(px.now)) parts.push(relativeDay(day, px.now, lang));
  for (const c of [offerChip(best, i.qty, px.shoppingDay, lang, i.unit), agreementChip(best.state, lang)]) if (c) parts.push(c);
  const cheaper = p!.alternatives.filter((q) => best.cents - q.priceCents > 0);
  if (phase !== 'offline' && cheaper.length) parts.push({ chip: tr('alternative?', lang), tone: 'review' });
  return { sub: parts, amountCents: best.cents };
}

/** The item's second line as parts (the prototype lays each in a flex row with a gap, a literal "·" between). */
function rowView(i: ItemView, mode: Mode, grouped: boolean, lang: Lang, px: PriceCtx | undefined, now: Date): ItemRowView {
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
  let amountCents: number | null | undefined = mode === 'closed' || grouped || mode === 'shopped' ? money2 ?? null : undefined;
  if (px && px.phase !== 'open' && mode === 'open') ({ sub, amountCents } = priced(i, px, sub, amountCents, lang));
  const mv = markerView(i.marker, now, lang);
  if (mv) sub = [...sub, { marker: mv }];
  const qty = i.qty !== 1 ? `× ${String(i.qty).replace('.', ',')}${i.unit === 'kg' ? ' kg' : i.unit === 'l' ? ' L' : ''}` : undefined;
  return {
    id: i.id, name: nameOf(i, lang), color: i.categoryKey ? categoryColor(i.categoryKey) : null, checked: i.checked, disabled: mode === 'closed',
    always: i.always ? tr('always', lang) : undefined, qty: qty ? tr(qty, lang) : undefined, priv: i.priv ? t('private', lang) : undefined, sub, subChip,
    amountCents,
  };
}

const Header = memo(function Header({ children }: { children: React.ReactNode }) { return <View>{children}</View>; });

function Suggested({ items, onAdd, lang }: { items: Due[]; onAdd: (productId: number) => void; lang: Lang }) {
  const { color, space } = useTheme();
  const byName = useMemo(() => new Map(items.map((s) => [nameOf({ text: s.canonicalName, ...s }, lang), s.productId])), [items, lang]);
  if (!items.length) return null;
  return (
    <>
      <Txt style="small" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('suggested-from-what-you-often-buy', lang)}</Txt>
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
      <Tile icon={s.categoryKey === CATEGORY_KEY.household ? 'store' : 'cart'} color={s.categoryKey ? categoryColor(s.categoryKey) : color['ink-2']} />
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

/** `priceSources`: the sources Check prices asks (tests pass fakes; the app uses the registry). */
export function ListDetail({ id, priceSources }: { id: string; priceSources?: PriceSource[] }) {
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
  const demo = useSession((s) => s.demo);
  const demoState = useSession((s) => s.state);
  const check = usePriceCheck(id, { sources: priceSources });
  const pr = useListPrices(id, m?.mode !== 'closed');

  useEffect(() => { if (notFound) router.replace('/shopping' as Href); }, [notFound, router]);
  // A check that could not ask anyone and has no old prices to show: the screen stays as it was, so say why.
  const wasRunning = useRef(false);
  const model = pr.model;
  const hasPrices = !!model && [...model.items.values()].some((x) => x.best);
  const offlineEmpty = !!pr.check?.offline && !hasPrices;
  useEffect(() => {
    if (wasRunning.current && !check.running && offlineEmpty) showToast(t('no-connection-try-again', lang));
    wasRunning.current = check.running;
  }, [check.running, offlineEmpty, showToast, lang]);

  const closed = m?.mode === 'closed';
  // Receipts have paid for the planned items (the shopping is done): the frame after shopping.
  const shopped = !closed && paidCents != null && plannedCents != null && !!items && items.every((i) => i.plannedCents == null || i.checked);
  const mode: Mode = closed ? 'closed' : shopped ? 'shopped' : 'open';
  const grouped = !!items && items.some((i) => i.plannedStore != null);
  const phase: Phase = mode !== 'open' ? 'open'
    : demo ? (['checking', 'prices', 'offline', 'plan'].includes(demoState ?? '') ? (demoState as Phase) : 'open')
    : check.running ? 'checking' : grouped ? 'plan' : pr.check?.offline && hasPrices ? 'offline' : hasPrices ? 'prices' : 'open';
  const shoppingDay = buyingDay(list?.shoppingDay, today);

  const sections = useMemo<Section[]>(() => {
    if (!items || !items.length) return [];
    if (closed) return [{ key: 'items', head: { kind: 'plain', text: t('items', lang) }, data: items }];
    if (!grouped) return [{ key: 'tobuy', head: { kind: 'plain', text: t('to-buy', lang) }, data: items }];
    const by = new Map<string, ItemView[]>();
    const none: ItemView[] = [];
    for (const i of items) { if (i.plannedStore) by.set(i.plannedStore, [...(by.get(i.plannedStore) ?? []), i]); else none.push(i); }
    const cents = (xs: ItemView[]) => xs.reduce((a, i) => a + (i.paidCents ?? i.plannedCents ?? 0), 0);
    const stores: Section[] = [...by].map(([store, data]) => ({ key: `store-${store}`, head: { kind: 'store' as const, name: store, label: storeLabel(store, m?.storeNames), cents: cents(data) }, data }))
      .sort((a, b) => (b.head as { cents: number }).cents - (a.head as { cents: number }).cents);
    return [...stores, ...(none.length ? [{ key: 'noprice', head: { kind: 'plain' as const, text: t('no-price', lang) }, data: none }] : [])];
  }, [items, closed, grouped, lang, m?.storeNames]);

  const views = useMemo(() => new Map((items ?? []).map((i) => {
    const prices = model?.items.get(i.id);
    return [i.id, rowView(i, mode, grouped, lang, { phase, prices, shoppingDay, now, pending: phase === 'checking' && (demo ? !prices?.best : !check.doneIds.has(i.id) || (!prices?.best && !!prices?.alternatives.length)), storeNames: m?.storeNames }, now)] as const;
  })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [items, mode, grouped, lang, digits, model, phase, shoppingDay, check.doneIds, m?.storeNames]);

  const tick = useCallback((itemId: number) => { d.toggle(itemId).catch(() => showToast(t('couldn-t-save-try-again', lang))); }, [d.toggle, showToast, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  // Under the price phases an item opens its prices; a plan's no-price group and the other frames open the item itself.
  const openItem = useCallback((itemId: number) => {
    if (closed || !list) return;
    const priced = phase === 'checking' || phase === 'prices' || phase === 'offline' || (phase === 'plan' && !!items?.find((i) => i.id === itemId)?.plannedStore);
    openSheet(priced ? 'item-prices' : 'list-item', { listId: list.id, itemId });
  }, [closed, list, openSheet, phase, items]);
  const acceptDue = useCallback((productId: number) => { const due = suggestions.find((x) => x.productId === productId); if (due) d.acceptSuggestion(due).catch(() => showToast(t('couldn-t-save-try-again', lang))); }, [suggestions, d.acceptSuggestion, showToast, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const skipDue = useCallback((productId: number) => { d.skipSuggestion(productId).catch(() => showToast(t('couldn-t-save-try-again', lang))); }, [d.skipSuggestion, showToast, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // One tap, one list: a second tap while the first is writing is ignored.
  const go = useCallback(async (make: Made) => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await make();
      router.push((next != null ? `/shopping/lists/${next}` : '/shopping') as Href);
    } catch (e) { log.error('listDetail finish/reuse failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); } finally { setBusy(false); }
  }, [busy, router, showToast, lang]);

  const rowCount = useMemo(() => new Map(sections.map((s) => [s.key, s.data.length])), [sections]);
  const indexIn = useMemo(() => new Map(sections.flatMap((s) => s.data.map((i, n) => [`${s.key}:${i.id}`, n] as const))), [sections]);
  const renderItem = useCallback<SectionListRenderItem<ItemView, Section>>(({ item, section }) => {
    const v = views.get(item.id);
    if (!v) return null;
    return (
      <ListSlice index={indexIn.get(`${section.key}:${item.id}`) ?? 0} count={rowCount.get(section.key) ?? 1}>
        <ListItemRow v={v} tickLabel={`${tr('Tick', lang)} ${v.name}`} onTick={tick} onOpen={openItem} />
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}><StoreDot name={h.name} /><Txt style="section" numberOfLines={1}>{h.label}</Txt></View>
        <MoneyText cents={h.cents} size="m" />
      </View>
    );
  }, []);

  if (!m || !list || !items) return <View testID="screen-list-detail" style={{ flex: 1, backgroundColor: color.paper }}><ScreenHeader back={{ label: t('shopping', lang), onPress: () => goBack(router, '/shopping') }} /></View>;

  const { receipts, done, total } = m;
  const empty = items.length === 0;
  const names = list.storeKeys.map((k) => storeLabel(k, m.storeNames));
  const period = periodLabel(list, today, lang);
  const diff = paidCents != null && plannedCents != null ? paidCents - plannedCents : 0;
  const from = receipts.length ? tr(`From ${receipts.length} ${receipts.length === 1 ? 'receipt' : 'receipts'}: ${receipts.map((r) => `${r.store} ${rawDayMonth(r.day)}`).join(lang === 'ar' ? '، ' : ', ')}.`, lang) : undefined;
  // A shop whose price file failed is named only when it is left without a price: its app answered for the rest.
  const missed = (pr.check?.failed ?? []).filter((f) => f.sourceId !== '');
  const priceless = (store: string) => ![...(model?.items.values() ?? [])].some((x) => x.lines.some((l) => l.store === store));
  const failedStores = phase === 'prices' || (phase === 'open' && pr.nothing) ? [...new Set(missed.filter((f) => f.kind !== 'file' || priceless(f.store)).map((f) => f.store))] : [];
  const failedBanners = failedStores.map((store) => {
    const file = [...(model?.items.values() ?? [])].flatMap((x) => x.lines.filter((l) => l.store === store).flatMap((l) => l.quotes)).filter((q) => q.kind === 'file').map((q) => q.fetchedAt).sort().pop();
    return <Banner key={store} tone="tight" title={verbatim('VALUE prices are not available right now.', storeLabel(store, m.storeNames), lang)}
      sub={file ? verbatim('Its prices come from the price file of VALUE. The other sources still count.', dayLabel(file.slice(0, 10), lang), lang) : tr('The other sources still count.', lang)}
      actions={[{ label: tr('Try again', lang), onPress: check.start }]} />;
  });
  const skipped = phase === 'prices' ? pr.check?.skipped ?? 0 : 0;
  const saves = (c: number | null | undefined) => (c != null && c > 0 ? `${tr('saves', lang)} ${formatCents(c, { lang })}` : undefined);
  // The teaser shows the plan the sheet starts on: the best two stores, or the single store when a second stop is not worth it (cheapest per item needs three stops).
  const best = model ? model.plans[defaultPlan(model, null)] : undefined;
  const stops = best && model ? planStops(best, model) : [];
  const plannedTotal = items.reduce((a, i) => a + (i.plannedCents ?? 0), 0);
  const plannedItems = items.filter((i) => i.plannedCents != null).length;
  const plannedStores = new Set(items.map((i) => i.plannedStore).filter((x) => x != null)).size;
  // "7 of 12": items finished at every store (the demo frame's own figure: the priced ones)
  const checked = demo ? (model ? [...model.items.values()].filter((x) => x.best).length : 0) : check.step.done;
  const file: StepItem = { label: tr('Price file (Checkjebon)', lang), status: demo || check.progress.some((p) => p.state !== 'busy') ? 'done' : 'current' };
  const shops = [...new Set(list.storeKeys.map((k) => priceStoreOf(k) ?? k))];
  const inFile = shops.some((k) => (priceSources?.filter((s) => s.stores.includes(k)) ?? sourcesFor(k)).some((s) => s.kind === 'file'));
  const steps: StepItem[] = phase !== 'checking' ? [] : shops.map((k, n): StepItem => {
    const p = check.progress.find((x) => x.store === k);
    // the demo frame: the first stores done, the next one being asked
    const status: StepItem['status'] = demo ? (n < 2 ? 'done' : 'current') : !p ? 'pending' : p.state === 'busy' ? 'current' : p.state === 'ok' ? 'done' : 'failed';
    return { label: storeLabel(k, m.storeNames), status };
  }).concat(inFile ? file : []);

  const addField = <AddField label={t('add-an-item', lang)} onPress={() => openSheet('add-item', { listId: list.id })} />;

  const header = (
    <Header>
      <DataText block style="title" textStyle={{ marginTop: 4 }}>{listTitle(list, lang)}</DataText>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
        {closed ? <Chip sm ci icon="check" label={t('finished', lang)} /> : <Chip sm ci icon="calendar" label={t(list.rhythm, lang)} />}
        <Txt style="meta" color={color['ink-2']}>{period}</Txt>
        {!closed && <><Txt style="meta" color={color['ink-2']}>·</Txt>
          <Press onPress={() => openSheet('list-settings', { listId: list.id })} accessibilityRole="link" hitSlop={12}><Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{tr('List settings', lang)}</Txt></Press></>}
      </View>

      {closed && (paidCents != null || plannedCents != null) && (
        <PaidVsPlanned labels={{ paid: tr('Paid', lang), planned: tr('Planned', lang) }} paidCents={paidCents ?? 0} plannedCents={plannedCents ?? 0} />
      )}
      {closed && (
        <>
          <View style={{ marginTop: 16 }}><Button label={t('use-again', lang)} variant="primary" icon="repeat" onPress={() => { void go(d.reuse); }} /></View>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{tr('Copies every item into a new open list that repeats the same way.', lang)}</Txt>
        </>
      )}

      {shopped && (
        <PaidVsPlanned labels={{ paid: tr('Paid', lang), planned: tr('Planned', lang), difference: tr('Difference', lang) }} paidCents={paidCents} plannedCents={plannedCents} differenceCents={diff} from={from} />
      )}

      {!closed && !shopped && phase === 'open' && (
        <>
          {addField}
          <Suggested items={suggestions} onAdd={acceptDue} lang={lang} />
          {!empty && <View style={{ marginTop: 8 }}>
            <ListRow title={t('shops', lang)} onPress={() => openSheet('list-stores', { listId: list.id })} right={<><StoreAvatarStack names={names} /><RowChevron /></>} />
          </View>}
          {!empty && <Card padded={false} style={{ marginTop: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
              <Txt style="section">{tr(`${done} of ${total}`, lang)}</Txt>
              <Txt style="meta" color={color['ink-2']}>{t('items-ticked', lang)}</Txt>
            </View>
            <ProgressBar fraction={total ? done / total : 0} />
          </Card>}
          {!empty && <View style={{ marginTop: 16 }}><Button label={tr('Check prices', lang)} variant="secondary" icon="search" onPress={check.start} /></View>}
          {/* A check that ended without a price: the shops that failed, or else that none was found. */}
          {!empty && failedBanners}
          {!empty && pr.nothing && !failedBanners.length && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('Prices checked. No current price was found for this list.', lang)}</Txt>}
        </>
      )}

      {phase === 'checking' && (
        <>
          <View style={{ marginTop: 8 }}>
            <ListRow title={t('shops', lang)} onPress={() => openSheet('list-stores', { listId: list.id })} right={<><StoreAvatarStack names={names} /><RowChevron /></>} />
          </View>
          <CheckProgress title={tr('Checking prices', lang)} count={tr(`${checked} of ${total}`, lang)} fraction={total ? checked / total : 0} steps={steps} note={tr('Only product words leave your phone. Every source gets one item at a time.', lang)} />
        </>
      )}

      {(phase === 'prices' || phase === 'offline') && model && (
        <>
          {phase === 'offline' ? (
            <Banner tone="over" title={verbatim('No connection. These prices are from VALUE.', whenLabel(model.pricedAt ?? now.toISOString(), now, lang), lang)} sub={tr('You can still tick items off. Check again when you are online.', lang)} actions={[{ label: tr('Check again', lang), onPress: check.start }]} />
          ) : failedBanners}
          {best && best.priced > 0 && <PlanTeaser title={tr('Best plan', lang)} cents={best.totalCents} saves={saves(best.savingCents)} stores={stops.map((x) => storeLabel(x.store, m.storeNames)).join(' + ')} onPress={() => openSheet('plan', { listId: list.id })} />}
          <View style={{ marginTop: 12 }}>
            <Button label={tr('Check again', lang)} variant="secondary" icon={phase === 'offline' ? 'wifi-off' : 'search'} disabled={phase === 'offline'} onPress={check.start} />
          </View>
          {skipped > 0 && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr(`Not all prices checked (${skipped} left)`, lang)}</Txt>}
        </>
      )}

      {phase === 'plan' && (
        <PlanSummary title={tr(PLAN_TITLE[plannedStores === 1 && list.chosenPlan !== 'per_item' ? 'one_store' : (list.chosenPlan as keyof typeof PLAN_TITLE) ?? 'two_stores'] ?? PLAN_TITLE.two_stores, lang)} change={tr('Change plan', lang)} cents={plannedTotal}
          saves={model && list.chosenPlan ? saves(model.plans[list.chosenPlan as keyof typeof PLAN_TITLE]?.savingCents ?? null) : undefined}
          meta={tr(`${plannedStores} ${plannedStores === 1 ? 'shop' : 'shops'} · ${plannedItems} of ${total} items priced`, lang)} onChange={() => openSheet('plan', { listId: list.id })} />
      )}

      {empty && !closed && (
        <>
          <EmptyState icon="list" text={tr('Nothing on this list yet.', lang)} paddingTop={32} action={{ label: t('add-an-item', lang), onPress: () => openSheet('add-item', { listId: list.id }) }} />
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

  const footer = !closed && !empty ? (
    <View>
      {m.shared ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{privateListNote(m.shared.others, lang)}</Txt> : null}
      {phase === 'prices' || phase === 'offline' || phase === 'plan' ? addField : null}
      {phase === 'prices' && model?.pricedAt ? (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{verbatim('Prices from VALUE. Offers that end before your shopping day are ignored.', whenLabel(model.pricedAt, now, lang), lang)}</Txt>
      ) : null}
      {phase === 'plan' ? <View style={{ marginTop: 16 }}><Button label={tr('Back to prices', lang)} variant="secondary" onPress={() => { pr.unchoose().catch(() => showToast(t('couldn-t-save-try-again', lang))); }} /></View> : null}
      {done > 0 ? (
        <View style={{ marginTop: SECTION_GAP }}>
          <Button label={tr('Finish list', lang)} variant="primary" onPress={() => { void go(d.finish); }} />
          {list.rhythm === 'week' && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{tr('Unticked items move to next week. Always-items return.', lang)}</Txt>}
        </View>
      ) : null}
    </View>
  ) : null;

  return (
    <View testID={`screen-list-detail${closed ? '-closed' : shopped ? '-shopped' : phase !== 'open' ? `-${phase}` : empty ? '-empty' : demo && demoState === 'shared' ? '-shared' : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      {/* C2: the page that checks prices reads back to its list's own title (Screen/ListDetail-Checking); every other state to Shopping. */}
      <ScreenHeader back={{ label: phase === 'checking' ? listTitle(list, lang) : t('shopping', lang), onPress: () => goBack(router, '/shopping') }} />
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
