import { useState } from 'react';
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
import { largeText } from '@/lib/largeText';
import { log, safeErr } from '@/lib/log';
import { sameSize } from '@/services/shopping/packs';
import { agreementChip, couponHint, estimatedChip, offerChip, priceSourceName, SOURCE, sourceIcons } from '@/services/shopping/priceText';
import { storeLabel } from '@/services/shopping/storeName';
import { priceStoreOf } from '@/integrations/prices';
import { DEMO_PRICE_ITEMS } from '@/data/demo/listPrices';
import { useListDetail } from '@/hooks/useListDetail';
import { useListPrices } from '@/hooks/usePriceCheck';
import type { PriceKind, Quote } from '@/engine/priceTypes';
import { buyingDay } from '@/engine/offers';
import type { Ask, StoreLine } from '@/services/shopping/prices';

// prototype/parts/areas/shopping-sheets.html Sheet/ItemPrices, -Differ, -Estimated and -Alternative: every quote of one item, per store of the list
// (its sources, offer and agreement, what each source said and when), a guess as such, the products that are perhaps the one with the owner's two
// answers, those that were answered with a way to change that (-Answered), those that are not counted, and which source counts. The price lines are what the engine (crossCheck, priceFor) made of the quotes.
/** "today", else the date ("12 Sep"): the sheet dates each quote, it does not say "yesterday". */
const dayOf = (q: Quote, now: Date, lang: Lang) => { const d = amsterdamDay(new Date(q.fetchedAt)); return d === amsterdamDay(now) ? relativeDay(d, now, lang) : dayLabel(d, lang); };
/** The product a quote is, as the shop calls it; a title without a size gets the quote's own ("Melk" -> "Melk · 1 l"), but for a single piece. */
const SIZE_UNIT = { kg: ['kg', 'g'], l: ['l', 'ml'], pc: ['st', 'st'] } as const;
function productOf(q: Quote): string {
  if (q.sizeNorm == null || q.unit == null || /\d/.test(q.title) || (q.unit === 'pc' && q.sizeNorm === 1)) return q.title;
  const [big, small] = SIZE_UNIT[q.unit];
  const n = q.unit !== 'pc' && q.sizeNorm < 1 ? Math.round(q.sizeNorm * 1000) : q.sizeNorm;
  return `${q.title} · ${n} ${q.unit !== 'pc' && q.sizeNorm < 1 ? small : big}`;
}
/** The words before the day of a line's price. */
const FROM: Record<PriceKind, string> = { app: 'app', file: 'price file', receipt: 'from your receipts' };
/** Why a product that was found has no part in the prices, beside one that has; null when it only costs more. A receipt line is the product itself: only its size can be wrong, or missing. `unit`: of an item in kilos or litres packs of every size are compared. */
function notCounted(q: Quote, beside: Quote | undefined, unit: Quote['unit']): string | null {
  if (q.kind === 'receipt') return q.sizeNorm == null ? 'not counted: size unknown' : 'not counted: other size';
  if ((unit === 'kg' || unit === 'l') && q.unit === unit && q.sizeNorm != null) return null;
  const same = beside?.sizeNorm != null ? sameSize(q, beside) : true;
  return same ? null : same === false ? 'not counted: other size' : 'not counted: size unknown';
}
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

/** "This is it" and "Not this" under a product that is perhaps the one: two equal buttons on one line, a line of the list of their own; under each other at large text. `counts`: without it a yes would change nothing, and is not offered (S-62). */
function AnswerRow({ busy, counts, onAnswer, lang }: { busy: boolean; counts: boolean; onAnswer: (yes: boolean) => void; lang: Lang }) {
  const below = largeText();
  return (
    <View testID="answer-row" style={{ flexDirection: below ? 'column' : 'row', gap: 8, paddingVertical: 12 }}>
      {([['This is it', true], ['Not this', false]] as const).filter(([, yes]) => counts || !yes).map(([words, yes]) => (
        <View key={words} style={below ? undefined : { flex: 1 }}><Button label={tr(words, lang)} variant="secondary" disabled={busy} onPress={() => onAnswer(yes)} /></View>
      ))}
    </View>
  );
}

function Body({ itemId, listId, frame }: { itemId: number; listId?: number; frame?: string }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, openSheet, showToast, hideToast } = useOverlay();
  const now = useClock();
  const [busy, setBusy] = useState(false);
  const d = useListDetail(String(listId ?? ''));
  const pr = useListPrices(String(listId ?? ''), true, frame);
  const item = d.items?.find((i) => i.id === itemId);
  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />);
  if (!item) return null;

  const p = pr.model?.items.get(item.id);
  const shoppingDay = buyingDay(d.list?.shoppingDay, amsterdamDay(now));
  const money = (c: number) => formatCents(c, { lang });
  // The shop whose sources disagree first, the sheet is about it; then the cheapest first, and the shops without a price as the list has them.
  const differing = p?.lines.find((l) => l.state === 'differs');
  const order = [...new Set([...(differing ? [differing.store] : []), ...(p?.lines.map((l) => l.store) ?? []), ...(d.list?.storeKeys ?? []).map((k) => priceStoreOf(k) ?? k)])];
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
    if (line.estimated) return { view: { key: store, store, name: label(store), nameChip: estimatedChip(lang), l3: tr('based on the other shops', lang), cents: line.cents } };
    const agree = agreementChip(line.state, lang);
    const differs = line.state === 'differs';
    const chips = [offerChip(line, item.qty, shoppingDay, lang, item.unit), couponHint(line, lang), differs ? null : agree].filter((c) => c != null);
    const view: PriceLineView = { key: store, store, name: label(store), sources: sourceIcons(line, lang).sources, chips, cents: line.cents, ...(differs ? { nameChip: agree!, note: tr(`counted: ${line.chosen.kind === 'app' ? 'app' : 'file'}`, lang) } : { l3: l3Of(line) }) };
    return { view, sub: differs ? [...line.quotes].sort((a, b) => (a.kind === b.kind ? NEWEST(a, b) : a.kind === 'app' ? -1 : 1)).map((q) => ({ q, counted: q === line.chosen })) : undefined };
  });
  const product = (q: Quote) => ({ store: q.store, name: label(q.store), sources: [{ kind: q.kind, label: priceSourceName(q.kind, lang) }], dim: true });
  const other = (q: Quote) => ({ ...product(q), chips: [{ chip: tr('alternative?', lang), tone: 'review' as const }] });
  /** What counts at a product's own shop, else the item's cheapest. */
  const beside = (q: Quote) => (p?.lines.find((l) => l.store === q.store && !l.estimated) ?? p?.best)?.chosen;
  /** Under a question whose yes would change nothing: why. */
  const whyNot = (q: Quote) => tr(notCounted(q, beside(q), item.unit) ?? (beside(q)?.kind === 'app' ? 'counted: app' : 'counted: file'), lang);
  const asked = new Set(p?.asks.map((a) => a.quote));
  const others: PriceLineView[] = (p?.alternatives ?? []).filter((q) => !asked.has(q)).map((q, n) => {
    const why = notCounted(q, beside(q), item.unit);
    return { key: `alt-${n}`, ...other(q), l3: dotLine([q.title, ...(why ? [tr(why, lang)] : [])], lang), cents: q.priceCents, faded: true };
  });
  const wanted = { id: item.id, wanted: item.canonicalName ?? item.text };
  const failed = (e: unknown) => { log.error('itemPrices answer failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); };
  const change = async (q: Quote) => {
    if (busy) return;
    setBusy(true);
    try { await pr.withdraw(wanted, q); } catch (e) { failed(e); } finally { setBusy(false); }
  };
  const answered = (p?.answered ?? []).map(({ quote: q, cents, yes }, n): PriceLineView => {
    const why = yes ? notCounted(q, beside(q), item.unit) : null; // its shop has a pack with a size by now
    return { key: `said-${n}`, ...product(q), l3: dotLine([q.title, tr(yes ? 'your answer: this is it' : 'your answer: not this', lang), ...(why ? [tr(why, lang)] : [])], lang), cents, action: { label: t('change', lang), onPress: () => { void change(q); } } };
  });
  const answer = async ({ quote }: Ask, yes: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const undo = await pr.answer(wanted, quote, yes);
      showToast(tr(yes ? 'Counted from now on' : 'Left out from now on', lang), { label: t('undo', lang), onPress: () => { hideToast(); undo().catch(failed); } });
    } catch (e) { failed(e); } finally { setBusy(false); }
  };

  // What is called the cheapest is the cheapest of what Kompas found, and only while nothing cheaper is still in question (UI spec 5.58).
  const named = pr.claims && p?.named ? p.best : null;
  const meta = differing ? verbatim('Sources disagree for VALUE: the freshest shop source is used', label(differing.store), lang)
    : named ? verbatim(named.offerApplied ? 'Cheapest found: VALUE with the offer' : 'Cheapest found: VALUE', label(named.store), lang) : null;
  const note = p?.lines.some((l) => l.estimated) ? 'An estimate is never the cheapest price.'
    : !differing && !p?.asks.length ? 'Two sources agreeing within 1 cent count as confirmed. Otherwise the freshest shop source wins.' : null;
  return (
    <>
      <DataText style="title" block>{nameOf(item, lang)}</DataText>
      {meta ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{meta}</Txt> : null}
      <View style={{ marginTop: 12 }}>
        <List>
          {rows.flatMap((r) => [<PriceLine key={r.view.key} v={r.view} />, ...(r.sub ?? []).map((s, n) => <SourceRow key={`${r.view.key}-${n}`} q={s.q} counted={s.counted} lang={lang} now={now} />)])}
        </List>
      </View>
      {p && p.asks.length > 0 && (
        <>
          <SectionHeader title={tr('Is this it?', lang)} />
          <List autoHeight>
            {p.asks.flatMap((a, n) => [
              <PriceLine key={`ask-${n}`} v={{ key: `ask-${n}`, ...other(a.quote), l3: a.counts ? productOf(a.quote) : dotLine([a.quote.title, whyNot(a.quote)], lang), cents: a.cents }} />,
              <AnswerRow key={`answer-${n}`} busy={busy} counts={a.counts} lang={lang} onAnswer={(yes) => { void answer(a, yes); }} />,
            ])}
          </List>
          {p.asks.some((a) => a.counts) ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('It does not count until you say so. Kompas remembers your answer for this product.', lang)}</Txt> : null}
        </>
      )}
      {others.length + answered.length > 0 && (
        <>
          <SectionHeader title={tr('Other products found', lang)} />
          <List>{[...answered, ...others].map((v) => <PriceLine key={v.key} v={v} />)}</List>
        </>
      )}
      {note ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr(note, lang)}</Txt> : null}
      <View style={{ marginTop: 12, alignItems: 'flex-start' }}>
        <Button label={tr('Edit item', lang)} variant="text" padding={0} onPress={() => { closeSheet(); openSheet('list-item', { listId, itemId: item.id }); }} />
      </View>
    </>
  );
}

type Props = { listId?: number; itemId?: number };
/** `frame`: the prototype's frame of this sheet, for the demo; without one the item and the prices are the page's own. */
function Prices({ listId, itemId, frame }: Props & { frame: keyof typeof DEMO_PRICE_ITEMS }) {
  const demo = useSession((s) => s.demo);
  const own = DEMO_PRICE_ITEMS[frame];
  const id = itemId ?? (demo ? own.itemId : undefined);
  return id == null ? null : <Body itemId={id} listId={listId} frame={own.frame} />;
}
export function ItemPrices(p: Props = {}) { return <Prices {...p} frame="prices" />; }
/** Over Today, with no item named: Volkoren brood, with a price that is a guess. */
export function ItemPricesEstimated(p: Props = {}) { return <Prices {...p} frame="estimated" />; }
/** Appelsap, with a product that is perhaps the one. */
export function ItemPricesAlternative(p: Props = {}) { return <Prices {...p} frame="alternative" />; }
/** Appelsap again, after two answers. */
export function ItemPricesAnswered(p: Props = {}) { return <Prices {...p} frame="answered" />; }
/** Eieren, where the sources disagree. */
export function ItemPricesDiffer(p: Props = {}) { return <Prices {...p} frame="differ" />; }
