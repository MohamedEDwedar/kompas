// Winkels (stores spec §3.2): one store as its screen shows it. One query path (loadStoreDetail: the store's detail,
// its spellings and the AI's open "same store?" questions); every text the screen and its rows show is made here once
// per data change (AGENTS.md §7). The insight line is its own query (the owner's model, cached per period, language
// and data; storeInsight). The demo shows the prototype's stores (src/data/demo/stores.ts).
import { useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { qk } from './queryKeys';
import { getDb, type Db } from '@/data/db';
import { variantsOfStore, type StoreVariant } from '@/data/repos/stores';
import { memberPurchasesAt, purchasesByIds } from '@/data/repos/purchases';
import { markersFor } from '@/sharing/markers';
import { markerView, type MarkerView } from '@/sharing/markerView';
import { demoStoreHousehold } from '@/data/demo/shared';
import { demoStore } from '@/data/demo/stores';
import { storeDetail, type StoreDetail } from '@/services/stores/queries';
import { pendingSuggestions, answerSuggestion } from '@/services/stores/storeAi';
import { storeInsight } from '@/services/stores/insight';
import type { PurchaseSource, StorePurchase } from '@/services/stores/purchases';
import type { IconName } from '@/components/icons.gen';
import { SOURCE_ICON, SOURCE_LABEL_ID } from '@/components/StoreRow';
import { receiptSourceLabel } from '@/services/receipts/sourceLabel';
import { t, tr, trName, trStored } from '@/i18n';
import type { Href } from 'expo-router';
import { itemName } from '@/i18n/itemName';
import { aiPercent, allNames,  lineItems, nextInstalment, sameShop, storeName, storeNameSeen, storeYearMeta } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay, monthName, rawMonthYear } from '@/lib/dates';
import { currentDigits, formatCents, formatCount } from '@/lib/money';
import { toDigits } from '@/lib/format';
import { FORMATTED, MODEL_PROSE } from '@/lib/queryMeta';
import { useSession, type Lang } from '@/state/session';
import { storeWindow } from './useStores';
import { periodRange, type TxPeriod } from '@/engine/cycle';

/** One purchase row: every text made; `href` null when there is nothing to open. */
export interface PurchaseRowView { id: string; href: Href | null; day: string; amount: string; refund: boolean; chips: string[]; items: string | null }
export interface MonthView { key: string; head: string; total: string; rows: PurchaseRowView[] }
export interface NameRowView { id: string; name: string; sub: string; icon: IconName; iconLabel: string; how: string | null }
export interface StoreDetailView {
  key: string;
  name: string;
  /** The name as stored (for the sheets: rename's field, merge's question). */
  plainName: string;
  badge: string;
  categoryKey: string | null;
  cycleAmount: string;
  /** What was spent in the picked period (the screen names the period itself, from its own pick). */
  periodAmount: string;
  /** For the Period sheet's own period names (this and last period follow the payday). */
  payday: number | null;
  yearMeta: string;
  bars: { values: number[]; max: number; start: string; end: string };
  /** Dictionary id of the demo's insight line (the demo has no model). */
  demoInsightId: string | null;
  suggestions: { otherKey: string; question: string }[];
  open: { id: string; label: string; sub: string | null; amount: string }[];
  months: MonthView[];
  items: { id: string; name: string; sub: string; amount: string }[];
  names: NameRowView[];
  allNamesLabel: string;
  /** Split is offered only when the store is more than its own key. */
  canSplit: boolean;
  /** The keys a split can take off: one row per key joined to the store, by its most seen spelling (Sheet/StoreSplit). */
  splitRows: { key: string; name: string; how: string; icon: IconName; iconLabel: string }[];
  /** Purchases household members shared for this shop: listed apart, never in the store's totals. */
  household?: { id: number; day: string; amount: string; marker: MarkerView | null }[];
}

const VARIANT_ICON: Record<StoreVariant['source'], IconName> = { ...SOURCE_ICON, ai: 'zap' };
const VARIANT_LABEL: Record<StoreVariant['source'], string> = { ...SOURCE_LABEL_ID, ai: 'ai' };

/** The route a purchase opens: its bank row, its receipt, its order's timeline row, the pay-later screen. */
function hrefOf(p: StorePurchase, orderRow: ReadonlyMap<number, number | null>): Href | null {
  switch (p.open.kind) {
    case 'transaction': return `/transactions/${p.open.id}`;
    case 'receipt': return `/receipts/${p.open.id}`;
    case 'liability': return '/plan/outstanding';
    case 'purchase': { const row = orderRow.has(p.open.id) ? orderRow.get(p.open.id) : p.open.id; return row != null ? `/purchases/${row}` : null; }
  }
}

export interface DetailInput {
  detail: StoreDetail;
  variants: StoreVariant[];
  suggestions: { otherKey: string; otherName: string; confidence: number }[];
  insightId: string | null;
  /** An order's timeline row (its placeholder or bank row), by purchase id. */
  orderRow: ReadonlyMap<number, number | null>;
}

/** The screen's text, in the language, from the store's figures (`today`: the Amsterdam day). */
export function storeDetailView(i: DetailInput, today: string, lang: Lang, payday: number | null = null): StoreDetailView {
  const d = i.detail;
  const shown = trName(d.name, lang);
  // A receipt's source reads like everywhere else (decision 5): receiptSourceLabel is its one producer; bank and pay later keep their words.
  const chipsOf = (p: StorePurchase): string[] => {
    const receipts = [...new Set((p.receipts ?? []).map((r) => receiptSourceLabel(r, lang)))];
    const word = (s: PurchaseSource) => t(SOURCE_LABEL_ID[s], lang);
    return [...p.sources.filter((s) => s === 'bank').map(word), ...receipts, ...p.sources.filter((s) => s === 'bnpl').map(word)];
  };
  const thisYear = today.slice(0, 4);
  const byMonth = new Map<string, StorePurchase[]>();
  for (const p of d.purchases) { const m = p.date.slice(0, 7); byMonth.set(m, [...(byMonth.get(m) ?? []), p]); }
  const aliasOf = new Map(d.aliases.map((a) => [a.key, a]));
  const values = d.months.map((m) => Math.max(0, m.cents));
  return {
    key: d.key,
    name: storeName(shown, lang),
    plainName: d.name,
    badge: (shown.trim()[0] ?? '?').toUpperCase(),
    categoryKey: d.categoryKey,
    cycleAmount: formatCents(d.cycleCents, { lang }),
    periodAmount: formatCents(d.periodCents, { lang }),
    payday,
    yearMeta: storeYearMeta(formatCents(d.yearCents, { lang, whole: true }), formatCents(d.avgCents, { lang }), lang),
    bars: { values, max: Math.max(1, ...values), start: tr(rawMonthYear(today, 11), lang), end: tr(rawMonthYear(today), lang) },
    demoInsightId: i.insightId,
    suggestions: i.suggestions.map((s) => ({ otherKey: s.otherKey, question: sameShop(s.otherName, shown, lang) })),
    open: d.open.map((o, n) => ({ id: `open:${n}`, label: storeName(trName(o.label, lang), lang), sub: o.dueDate ? nextInstalment(formatDay(o.dueDate, 'en'), lang) : null, amount: formatCents(o.cents, { lang }) })),
    months: [...byMonth].map(([key, ps]) => {
      const [y, m] = key.split('-');
      return {
        key,
        head: y === thisYear ? monthName(Number(m), lang) : `${monthName(Number(m), lang)} ${toDigits(y, currentDigits(lang))}`,
        total: formatCents(ps.reduce((a, p) => a + p.cents, 0), { lang }),
        rows: ps.map((p) => ({
          id: p.id,
          href: hrefOf(p, i.orderRow),
          day: formatDay(p.date, lang),
          amount: p.cents < 0 ? formatCents(-p.cents, { lang, sign: 'plus' }) : formatCents(p.cents, { lang }),
          refund: p.cents < 0,
          chips: [...chipsOf(p), ...(p.status === 'pending' ? [t('not-charged-yet', lang)] : [])],
          items: p.status === 'refunded' ? t('refunded', lang) : p.lineCount > 0 ? lineItems(p.lineCount, lang) : null,
        })),
      };
    }),
    items: d.topItems.map((it) => ({ id: it.name, name: it.canonicalName ? itemName({ name: it.name, canonicalName: it.canonicalName, nameEn: it.nameEn ?? null, nameAr: it.nameAr ?? null }, lang).main : trStored(it.name, lang), sub: `${formatCount(it.count, { lang })}×`, amount: formatCents(it.cents, { lang }) })),
    names: i.variants.map((v) => {
      const a = v.aliasKey === d.key ? null : aliasOf.get(v.aliasKey);
      return {
        id: `${v.aliasKey}\u0000${v.source}\u0000${v.rawName}`,
        name: storeName(v.rawName, lang),
        sub: storeNameSeen(formatDay(v.firstSeen.slice(0, 10), 'en'), v.seenCount, formatDay(v.lastSeen.slice(0, 10), 'en'), lang),
        icon: VARIANT_ICON[v.source],
        iconLabel: t(VARIANT_LABEL[v.source], lang),
        how: a ? howJoined(a, lang) : null,
      };
    }),
    allNamesLabel: allNames(i.variants.length, lang),
    canSplit: d.aliases.length > 0,
    splitRows: d.aliases.map((a) => {
      const v = i.variants.find((x) => x.aliasKey === a.key); // most seen first
      return {
        key: a.key,
        name: storeName(v?.rawName ?? a.key.replace(/^(name|iban):/, ''), lang),
        how: howJoined(a, lang),
        icon: v ? VARIANT_ICON[v.source] : 'bank',
        iconLabel: t(v ? VARIANT_LABEL[v.source] : 'bank', lang),
      };
    }),
  };
}

/** How a key joined its store: the bank link, the AI at its confidence, or the owner. */
function howJoined(a: { source: string; confidence: number | null }, lang: Lang): string {
  return a.source === 'manual' ? t('by-you', lang) : a.source === 'ai' ? aiPercent(Math.round((a.confidence ?? 0) * 100), lang) : t('bank-link', lang);
}

/** The screen's one query (the hook's queryFn; the perf test times it). */
export async function loadStoreDetail(db: Db, key: string, now: Date, lang: Lang, period: TxPeriod = 'all'): Promise<StoreDetailView | null> {
  const w = await storeWindow(db, now);
  const detail = await storeDetail(db, key, { ...w, period: periodRange(period, w.payday, now, w.salaryDates) });
  if (!detail) return null;
  const orders = [...new Set(detail.purchases.filter((p) => p.open.kind === 'purchase').map((p) => p.open.id))];
  const [variants, suggestions, rows] = await Promise.all([
    variantsOfStore(db, detail.key),
    pendingSuggestions(db, detail.key),
    purchasesByIds(db, orders),
  ]);
  const view = storeDetailView({ detail, variants, suggestions, insightId: null, orderRow: new Map(rows.map((r) => [r.id, r.tx])) }, w.today, lang, w.payday);
  const theirs = await memberPurchasesAt(db, view.plainName);
  if (!theirs.length) return view;
  const marks = await markersFor(db, 'purchase', theirs.map((p) => p.id));
  return { ...view, household: theirs.map((p) => ({ id: p.id, day: formatDay(p.purchasedAt.slice(0, 10), lang), amount: formatCents(p.totalCents, { lang }), marker: markerView(marks.get(p.id), now, lang) })) };
}

/** The demo's store for the picked period (null for an unknown key). */
export function demoDetailView(key: string, now: Date, lang: Lang, period: TxPeriod): StoreDetailView | null {
  const s = demoStore(key);
  if (!s) return null;
  const range = periodRange(period, 24, now);
  const purchases = range ? s.detail.purchases.filter((p) => p.date >= range.from && p.date <= range.to) : s.detail.purchases;
  // The demo's lines are not dated: "Often bought" is shown only while the period holds a purchase that has lines.
  const topItems = range && !purchases.some((p) => p.lineCount > 0) ? [] : s.detail.topItems;
  const detail = { ...s.detail, purchases, topItems, periodCents: purchases.reduce((a, p) => a + p.cents, 0) };
  return storeDetailView({ ...s, detail, orderRow: new Map() }, amsterdamDay(now), lang, 24);
}

/** The store (undefined while loading, null for an unknown key). */
export function useStoreDetail(key: string, period: TxPeriod = 'all'): StoreDetailView | null | undefined {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const digits = useSession((s) => s.digits);
  const state = useSession((s) => s.state);
  const now = useClock();
  const q = useQuery({ queryKey: [qk.store, key, demo, lang, period], meta: FORMATTED, enabled: !demo, placeholderData: keepPreviousData, queryFn: () => loadStoreDetail(getDb(), key, now, lang, period) });
  const demoView = useMemo(() => {
    if (!demo) return undefined;
    const v = demoDetailView(key, now, lang, period);
    return v && state === 'shared' ? { ...v, household: demoStoreHousehold(lang) } : v;
    // digits: the demo's texts follow the owner's digits choice too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, key, lang, digits, period, state]);
  return demo ? demoView : q.data;
}

/** The insight line in the app's language, or null (no model, nothing to say, or a sentence that failed the checks). */
export function useStoreInsight(key: string, view: StoreDetailView | null | undefined): string | null {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const now = useClock();
  // The sentence describes the current cycle, so the cycle's start is in the key: after payday it is asked again.
  const win = useQuery({ queryKey: [qk.store, 'window', amsterdamDay(now)], enabled: !demo, staleTime: Infinity, queryFn: () => storeWindow(getDb(), now) });
  const q = useQuery({
    queryKey: [qk.store, key, 'insight', demo, lang, win.data?.cycle.start], meta: MODEL_PROSE, enabled: !demo && !!view && !!win.data, staleTime: Infinity,
    queryFn: async () => storeInsight(getDb(), key, lang, win.data!),
  });
  if (demo) return view?.demoInsightId ? t(view.demoInsightId, lang) : null;
  return q.data ?? null;
}

/** The owner's Yes / No on "Is '<name>' the same shop as <store>?": kept as a manual answer, never asked again. */
export function useAnswerSuggestion(key: string) {
  const client = useQueryClient();
  const demo = useSession((s) => s.demo);
  return useMutation({
    mutationFn: async (v: { otherKey: string; same: boolean }) => { if (!demo) await answerSuggestion(getDb(), key, v.otherKey, v.same, new Date()); },
    onSuccess: () => invalidateStore(client, key),
  });
}

/** After a write (storeEdit): the list and this store only (AGENTS.md §7), never the whole cache. */
export function invalidateStore(client: Pick<QueryClient, 'invalidateQueries'>, key: string): Promise<void> {
  return Promise.all([client.invalidateQueries({ queryKey: [qk.stores] }), client.invalidateQueries({ queryKey: [qk.store, key] })]).then(() => undefined);
}
