import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { DataText } from '../primitives/DataText';
import { Button } from '../Button';
import { Icon } from '../Icon';
import { List } from '../List';
import { MoneyText } from '../MoneyText';
import { PriceLine, type PriceLineView } from '../PriceLine';
import { SectionHeader } from '../SectionHeader';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useClock } from '@/lib/clock';
import { amsterdamDay, relativeDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { isolateAmounts, t, tr } from '@/i18n';
import { dotLine, verbatim } from '@/i18n/compose';
import { dayLabel, nameOf } from '@/lib/listText';
import { agreementChip, couponHint, offerChip, priceSourceName, SOURCE, sourceIcons } from '@/services/shopping/priceText';
import { storeLabel } from '@/services/shopping/storeName';
import { priceStoreOf } from '@/integrations/prices';
import { DEMO_PRICE_ITEMS } from '@/data/demo/listPrices';
import { useListDetail } from '@/hooks/useListDetail';
import { useListPrices } from '@/hooks/usePriceCheck';
import type { PriceKind, Quote } from '@/engine/priceTypes';
import { buyingDay } from '@/engine/offers';
import type { StoreLine } from '@/services/shopping/prices';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ItemPrices and -Differ: every quote of one item, per store of the list
// (its sources, offer and agreement, what each source said and when), the products found that are not counted, and which
// source counts. Read only: the screen's price lines are what the engine (crossCheck, priceFor) made of these quotes.
/** "today", else the date ("12 Sep"): the sheet dates each quote, it does not say "yesterday". */
const dayOf = (q: Quote, now: Date, lang: Lang) => { const d = amsterdamDay(new Date(q.fetchedAt)); return d === amsterdamDay(now) ? relativeDay(d, now, lang) : dayLabel(d, lang); };
/** The product a quote is, as the shop calls it; a title without a size gets the quote's own ("Melk" -> "Melk · 1 l"). */
const SIZE_UNIT = { kg: ['kg', 'g'], l: ['l', 'ml'], pc: ['st', 'st'] } as const;
function productOf(q: Quote): string {
  if (q.sizeNorm == null || q.unit == null || /\d/.test(q.title)) return q.title;
  const [big, small] = SIZE_UNIT[q.unit];
  const n = q.unit !== 'pc' && q.sizeNorm < 1 ? Math.round(q.sizeNorm * 1000) : q.sizeNorm;
  return `${q.title} · ${n} ${q.unit !== 'pc' && q.sizeNorm < 1 ? small : big}`;
}
/** The words before the day of a line's price. */
const FROM: Record<PriceKind, string> = { app: 'app', file: 'price file', receipt: 'from your receipts' };
/** Why a product that was found has no part in the prices. A receipt line is the product itself: only its size can be wrong, or missing. */
const notCounted = (q: Quote): string => (q.kind === 'receipt' && q.sizeNorm == null ? 'not counted: size unknown' : q.kind === 'receipt' || /\d/.test(q.title) ? 'not counted: other size' : 'not counted: other product');
const NEWEST = (a: Quote, b: Quote) => (a.fetchedAt < b.fetchedAt ? 1 : a.fetchedAt > b.fetchedAt ? -1 : 0);

/** One source's quote under a store that disagrees with itself (`.row` indented under the store's badge). */
function SourceRow({ q, counted, lang, now }: { q: Quote; counted: boolean; lang: Lang; now: Date }) {
  const { color } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, paddingStart: 48, borderTopWidth: 1, borderTopColor: color.rule }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt>{priceSourceName(q.kind, lang)}</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: 8, marginTop: 2 }}>
          <Icon name={SOURCE[q.kind].icon} size={14} color={color['ink-3']} />
          <Txt style="meta" color={color['ink-2']}>{dayOf(q, now, lang)}</Txt>
          <Txt style="meta" color={color['ink-2']}>·</Txt>
          <Txt style="meta" color={color['ink-2']} numberOfLines={1} textStyle={{ flexShrink: 1 }}>{productOf(q)}</Txt>
        </View>
      </View>
      <MoneyText cents={q.priceCents} size="m" color={counted ? undefined : color['ink-2']} />
    </View>
  );
}

function Body({ itemId, listId }: { itemId: number; listId?: number }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, openSheet } = useOverlay();
  const now = useClock();
  const d = useListDetail(String(listId ?? ''));
  const pr = useListPrices(String(listId ?? ''));
  const item = d.items?.find((i) => i.id === itemId);
  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />);
  if (!item) return null;

  const p = pr.model?.items.get(item.id);
  const shoppingDay = buyingDay(d.list?.shoppingDay, amsterdamDay(now));
  const money = (c: number) => formatCents(c, { lang });
  const order = [...new Set([...(d.list?.storeKeys ?? []).map((k) => priceStoreOf(k) ?? k), ...(p?.lines.map((l) => l.store) ?? [])])];
  const appDown = new Set((pr.check?.failed ?? []).filter((f) => f.kind === 'app').map((f) => f.store));
  const day = (q: Quote) => dayOf(q, now, lang);
  const label = (store: string) => storeLabel(store, d.model?.storeNames); // every store name on the sheet reads as the Shops screen has it

  const l3Of = (line: StoreLine): string => {
    const kinds = (['app', 'file', 'receipt'] as const).filter((k) => line.quotes.some((q) => q.kind === k));
    const newest = (k: PriceKind) => [...line.quotes].filter((q) => q.kind === k).sort(NEWEST)[0];
    const parts = [productOf(line.chosen)];
    parts.push(...(kinds.length > 1 ? kinds.map((k) => `${tr(k, lang)} ${money(newest(k).priceCents)}`) : [`${tr(FROM[kinds[0]], lang)} ${day(newest(kinds[0]))}`]));
    if (line.chosen.offer?.validUntil) parts.push(`${tr('offer until', lang)} ${dayLabel(line.chosen.offer.validUntil, lang)}`);
    if (appDown.has(line.store)) parts.push(tr('app not reachable', lang));
    return isolateAmounts(dotLine(parts, lang), lang);
  };

  const rows: { view: PriceLineView; sub?: { q: Quote; counted: boolean }[] }[] = order.map((store) => {
    const line = p?.lines.find((l) => l.store === store);
    if (!line) return { view: { key: store, store, name: label(store), note: tr('no price', lang), cents: null } };
    const agree = agreementChip(line.state, lang);
    const differs = line.state === 'differs';
    const chips = [offerChip(line, item.qty, shoppingDay, lang, item.unit), couponHint(line, lang), differs ? null : agree].filter((c) => c != null);
    const view: PriceLineView = { key: store, store, name: label(store), sources: sourceIcons(line, lang).sources, chips, cents: line.cents, ...(differs ? { nameChip: agree!, note: tr(`counted: ${line.chosen.kind === 'app' ? 'app' : 'file'}`, lang) } : { l3: l3Of(line) }) };
    return { view, sub: differs ? [...line.quotes].sort((a, b) => (a.kind === b.kind ? NEWEST(a, b) : a.kind === 'app' ? -1 : 1)).map((q) => ({ q, counted: q === line.chosen })) : undefined };
  });
  const others: PriceLineView[] = (p?.alternatives ?? []).map((q, n) => ({
    key: `alt-${n}`, store: q.store, name: label(q.store), sources: [{ kind: q.kind, label: priceSourceName(q.kind, lang) }], chips: [{ chip: tr('alternative?', lang), tone: 'review' as const }],
    l3: dotLine([q.title, tr(notCounted(q), lang)], lang), cents: q.priceCents, faded: true, dim: true,
  }));

  const differing = p?.lines.find((l) => l.state === 'differs');
  const meta = differing ? verbatim('Sources disagree for VALUE: the freshest shop source is used', label(differing.store), lang)
    : p?.best ? verbatim(p.best.offerApplied ? 'Cheapest now: VALUE with the offer' : 'Cheapest now: VALUE', label(p.best.store), lang) : tr('no price', lang);
  return (
    <>
      <DataText style="title" block>{nameOf(item, lang)}</DataText>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{meta}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          {rows.flatMap((r) => [<PriceLine key={r.view.key} v={r.view} />, ...(r.sub ?? []).map((s, n) => <SourceRow key={`${r.view.key}-${n}`} q={s.q} counted={s.counted} lang={lang} now={now} />)])}
        </List>
      </View>
      {others.length > 0 && (
        <>
          <SectionHeader title={tr('Other products found', lang)} />
          <List>{others.map((v) => <PriceLine key={v.key} v={v} />)}</List>
        </>
      )}
      {!differing && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('Two sources agreeing within 1 cent count as confirmed. Otherwise the freshest shop source wins.', lang)}</Txt>}
      <View style={{ marginTop: 12, alignItems: 'flex-start' }}>
        <Button label={tr('Edit item', lang)} variant="text" padding={0} onPress={() => { closeSheet(); openSheet('list-item', { listId, itemId: item.id }); }} />
      </View>
    </>
  );
}

export function ItemPrices({ listId, itemId }: { listId?: number; itemId?: number } = {}) {
  const demo = useSession((s) => s.demo);
  const id = itemId ?? (demo ? DEMO_PRICE_ITEMS.prices : undefined);
  return id == null ? null : <Body itemId={id} listId={listId} />;
}
/** Volkoren brood: a price that is a guess. */
export function ItemPricesEstimated({ listId, itemId }: { listId?: number; itemId?: number } = {}) {
  return <ItemPrices listId={listId} itemId={itemId ?? 3} />;
}
/** Appelsap: a product that is perhaps the one, with the owner's two answers. */
export function ItemPricesAlternative({ listId, itemId }: { listId?: number; itemId?: number } = {}) {
  return <ItemPrices listId={listId} itemId={itemId ?? 9} />;
}
/** The frame where the sources disagree (over Today, with no item named, it is Eieren). */
export function ItemPricesDiffer({ listId, itemId }: { listId?: number; itemId?: number } = {}) {
  return <ItemPrices listId={listId} itemId={itemId ?? DEMO_PRICE_ITEMS.differ} />;
}
