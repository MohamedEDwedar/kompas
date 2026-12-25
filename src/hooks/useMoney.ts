import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { demoCategories, demoPeriodEnv, DEMO_HOUSEHOLD, demoProducts, demoShops, demoTotals } from '@/data/demo/money';
import { categoryRows, namesOf } from '@/data/repos/categories';
import { categoryTotals, moneyTotals, type CategoryRow, type MoneyTotals } from '@/data/repos/money';
import { ranked, risers, type AnalyticsInput, type Riser } from '@/engine/itemAnalytics';
import { resolvePeriod, type PeriodSel, type ResolvedPeriod } from '@/engine/period';
import { t, trName, trStored } from '@/i18n';
import { boughtTimes, deltaVsLastPeriod, storeName } from '@/i18n/compose';
import { itemName } from '@/i18n/itemName';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { FORMATTED } from '@/lib/queryMeta';
import { shopTotals, type ShopRow } from '@/services/stores/shopTotals';
import { aliasMap } from '@/services/stores/purchases';
import { householdOn, type Scope } from '@/sharing/scope';
import { usePeriod } from '@/state/period';
import { useSession, type Lang } from '@/state/session';
import { periodAnalytics } from './analyticsInput';
import { qk } from './queryKeys';
import { periodEnv, periodLabel } from './useResolvedPeriod';

export interface MoneyProductInput {
  key: string; label: string; categoryKey: string; totalCents: number; count: number; deltaPrevCents: number;
  nameEn?: string | null; nameAr?: string | null;
  /** The frames' "Other" rows: they have no price page and open their category. */
  opensCategory?: boolean;
}
export interface MoneyInput {
  lang: Lang; p: ResolvedPeriod; totals: MoneyTotals; categories: CategoryRow[]; household: boolean;
  scope?: Scope;
}
/** What By shop and By product are built from. `names`: the stored category names by key. */
export interface MoneyListInput { lang: Lang; p: ResolvedPeriod; names: Record<string, string> }
export type MoneyList = 'category' | 'shop' | 'product';
export interface MoneyShop { key: string; name: string; badge: string; categoryKey: string | null; categoryLabel: string | null; cents: number; deltaCents: number }
export interface MoneyProduct {
  /** The engine's key, "name:category" for a name bought under two categories. React key: `${categoryKey}:${key}`. */
  key: string; name: string; nameEn: string | null; nameAr: string | null; categoryKey: string; categoryLabel: string;
  cents: number; buys: number; buysLabel: string | null; deltaCents: number; opensCategory: boolean;
}
export interface MoneyModel {
  period: { label: string; compareNote: string | null; canPrev: boolean; canNext: boolean; open: boolean };
  figures: { inCents: number; outCents: number; keptCents: number; outFixedCents: number; outVariableCents: number; savedCents: number };
  /** "+ € 120 compared with last period"; null when nothing changed. */
  deltas: { in: string | null; out: string | null; kept: string | null };
  categories: { key: string; label: string; cents: number; deltaCents: number; kind: 'fixed' | 'variable'; /** Of what was spent; null for a row below zero, which is no share of it. */ shareBps: number | null }[];
  /** Read when their tab is first shown: absent until then. */
  shops?: MoneyShop[];
  products?: MoneyProduct[];
  household: boolean;
  /** The Mine / Shared / All choice the figures and By category were read with ('all' without a household). */
  scope: Scope;
}

/** The note under the picker: an open period counts the one before it only as far as this one has come. */
export const compareNote = (p: ResolvedPeriod, lang: Lang): string | null => (p.open && p.compares ? t('compared-with-the-same-days-last-period', lang) : null);

/** Each product's change, counted like every other figure: an open period takes the one before it only to the same day. */
export const periodRisers = (input: AnalyticsInput, p: ResolvedPeriod): Riser[] => risers(input, 'product', input.current, p.open ? p.compare.end : null, Number.POSITIVE_INFINITY);

// Nothing to compare with: no chip and no change on any row.
const change = (p: ResolvedPeriod, delta: number) => (p.compares ? delta : 0);
const categoryLabel = (i: MoneyListInput, key: string) => trStored(i.names[key] ?? key, i.lang);

export function buildMoney(i: MoneyInput): MoneyModel {
  const n = i.totals.now, b = i.totals.before;
  // The chips are whole euros: a change that rounds to nothing has none.
  const chip = (delta: number) => (Math.abs(change(i.p, delta)) < 50 ? null : deltaVsLastPeriod(formatCents(delta, { lang: i.lang, sign: 'plus', whole: true }), i.lang));
  // The shares are of what was spent, before the refunds: of Out itself a row could be more than 100 %.
  const spent = i.categories.reduce((a, c) => a + Math.max(0, c.cents), 0);
  return {
    period: { label: periodLabel(i.p.window, i.lang, i.p.sel), compareNote: compareNote(i.p, i.lang), canPrev: i.p.canPrev, canNext: i.p.canNext, open: i.p.open },
    figures: { inCents: n.inCents, outCents: n.outCents, keptCents: n.keptCents, outFixedCents: n.outFixedCents, outVariableCents: n.outVariableCents, savedCents: n.savedCents },
    deltas: { in: chip(n.inCents - b.inCents), out: chip(n.outCents - b.outCents), kept: chip(n.keptCents - b.keptCents) },
    // A list shows what has something in this period; what fell to nothing is on What changed.
    categories: i.categories.filter((c) => c.cents !== 0).map((c) => ({
      key: c.key, label: trStored(c.label, i.lang), cents: c.cents, deltaCents: change(i.p, c.deltaCents), kind: c.kind, shareBps: c.cents > 0 ? Math.round((c.cents / spent) * 10000) : null,
    })),
    household: i.household,
    scope: i.household ? i.scope ?? 'all' : 'all',
  };
}

export function shopRows(i: MoneyListInput & { shops: ShopRow[] }): MoneyShop[] {
  return i.shops.filter((s) => s.cents !== 0).map((s) => {
    const name = trName(s.name, i.lang);
    return { key: s.key, name: storeName(name, i.lang), badge: (name.trim()[0] ?? '?').toUpperCase(), categoryKey: s.categoryKey, categoryLabel: s.categoryKey ? categoryLabel(i, s.categoryKey) : null, cents: s.cents, deltaCents: change(i.p, s.deltaCents) };
  });
}

export function productRows(i: MoneyListInput & { products: MoneyProductInput[] }): MoneyProduct[] {
  return [...i.products].sort((x, y) => y.totalCents - x.totalCents).map((p) => {
    const nameEn = p.nameEn ?? null, nameAr = p.nameAr ?? null;
    return {
      key: p.key, name: itemName({ name: p.label, canonicalName: p.label, nameEn, nameAr }, i.lang).main, nameEn, nameAr, categoryKey: p.categoryKey, categoryLabel: categoryLabel(i, p.categoryKey),
      cents: p.totalCents, buys: p.count, buysLabel: p.count > 0 ? boughtTimes(p.count, i.lang) : null, deltaCents: change(i.p, p.deltaPrevCents), opensCategory: p.opensCategory ?? false,
    };
  });
}

const demoNames = () => Object.fromEntries(demoCategories.map((c) => [c.key, c.label]));

/** The period a list query reads, as the page's own query resolves it. */
async function periodNow(sel: PeriodSel, now: Date) {
  const db = getDb();
  const env = await periodEnv(db, now);
  return { db, env, p: resolvePeriod(sel, env) };
}

/**
 * What the figures and a list must share to stand side by side: what was asked for, and the days it came out to (a new
 * payday moves them under the same selection). The scope filters no list.
 */
const pairing = (asked: unknown[], p: ResolvedPeriod) => JSON.stringify([...asked, p.window.start, p.window.end]);

/** A list as its query holds it. `at` is its pairing with the page. */
type ListRead = { at: string; part: Pick<MoneyModel, 'shops' | 'products'> };

/**
 * Money: the figures and By category, and the list of the chosen tab. By shop and By product are queries of their own,
 * read when their tab is shown. What is returned is of one period: while the figures or the list of a newly chosen
 * period are still being read, the previous pair stays.
 */
export function useMoney(list: MoneyList = 'category'): { data: MoneyModel | undefined } {
  const client = useQueryClient();
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const sel = usePeriod((s) => s.sel);
  const scope = usePeriod((s) => s.scope);
  const day = amsterdamDay(now);
  const asked = [demo, state, lang, sel, day];
  // The day is in the keys: the open period, and after payday which one it is, follow it without a write.
  // Stepping the period or a scope chip keeps the page up until the new figures are read, instead of blanking it.

  const page = useQuery({
    queryKey: [qk.money, demo, state, lang, sel, scope, day], meta: FORMATTED, placeholderData: keepPreviousData,
    queryFn: async (): Promise<{ at: string; model: MoneyModel }> => {
      if (demo) {
        const p = resolvePeriod(sel, demoPeriodEnv(now));
        return { at: pairing(asked, p), model: buildMoney({ lang, p, totals: demoTotals, categories: demoCategories, household: DEMO_HOUSEHOLD, scope }) };
      }
      const { db, p } = await periodNow(sel, now);
      // Without a household the chips are hidden, so a choice made while there was one must not filter unseen.
      const household = await householdOn(db);
      const used = household ? scope : 'all';
      const [totals, categories] = await Promise.all([moneyTotals(db, p, used), categoryTotals(db, p, used)]);
      return { at: pairing(asked, p), model: buildMoney({ lang, p, totals, categories, household, scope: used }) };
    },
  });

  // Shops and products are whole, whatever the scope (they come from documents, shared or not).
  const shops = useQuery({
    queryKey: [qk.moneyShops, demo, state, lang, sel, day], meta: FORMATTED, placeholderData: keepPreviousData, enabled: list === 'shop',
    queryFn: async (): Promise<ListRead> => {
      if (demo) {
        const p = resolvePeriod(sel, demoPeriodEnv(now));
        return { at: pairing(asked, p), part: { shops: shopRows({ lang, p, shops: demoShops, names: demoNames() }) } };
      }
      const { db, env, p } = await periodNow(sel, now);
      // Read once, for the shops and for the names.
      const [aliases, cats] = await Promise.all([aliasMap(db), categoryRows(db)]);
      return { at: pairing(asked, p), part: { shops: shopRows({ lang, p, shops: await shopTotals(db, p, env.today, { aliases, categories: cats }), names: namesOf(cats) }) } };
    },
  });

  const products = useQuery({
    queryKey: [qk.moneyProducts, demo, state, lang, sel, day], meta: FORMATTED, placeholderData: keepPreviousData, enabled: list === 'product',
    queryFn: async (): Promise<ListRead> => {
      if (demo) {
        const p = resolvePeriod(sel, demoPeriodEnv(now));
        return { at: pairing(asked, p), part: { products: productRows({ lang, p, products: demoProducts(), names: demoNames() }) } };
      }
      const { db, env, p } = await periodNow(sel, now);
      const [cats, input] = await Promise.all([categoryRows(db), periodAnalytics(client, db, p, { demo, state, payday: env.payday, salaryDates: env.salaryDates })]);
      const moved = new Map(periodRisers(input, p).map((r) => [r.key, r.deltaCents]));
      const bought = ranked(input, 'product', null, input.current).map((r) => ({
        key: r.key, label: r.label, categoryKey: r.categoryKey!, totalCents: r.totalCents, count: r.count, deltaPrevCents: moved.get(r.key) ?? 0, nameEn: r.nameEn, nameAr: r.nameAr,
      }));
      return { at: pairing(asked, p), part: { products: productRows({ lang, p, products: bought, names: namesOf(cats) }) } };
    },
  });

  const chosen = list === 'shop' ? shops : list === 'product' ? products : undefined;
  const read = chosen?.data;
  // A list that could not be read holds nothing back: the new period's figures show, without rows. They count as the last that were of one period, so
  // they also stay while the list is read again.
  const failed = !!chosen?.isError && !page.isPlaceholderData;
  const together = useMemo(() => {
    if (!page.data) return undefined;
    if (list === 'category') return { list, model: page.data.model };
    if (read?.at === page.data.at) return { list, model: { ...page.data.model, ...read.part } };
    return failed ? { list, model: page.data.model } : undefined;
  }, [list, page.data, read, failed]);
  // The last figures and list that were of one period: they stay up while either is still being read.
  const [kept, setKept] = useState(together);
  if (together && together !== kept) setKept(together);
  return { data: together?.model ?? (kept?.list === list ? kept.model : page.data?.model) };
}
