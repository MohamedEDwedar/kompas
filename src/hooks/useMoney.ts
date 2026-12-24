import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { demoCategories, demoPeriodEnv, DEMO_HOUSEHOLD, demoProducts, demoShops, demoTotals } from '@/data/demo/money';
import { categoryRows, namesOf } from '@/data/repos/categories';
import { categoryTotals, moneyTotals, type CategoryRow, type MoneyTotals } from '@/data/repos/money';
import { ranked, risers, type AnalyticsInput, type Riser } from '@/engine/itemAnalytics';
import { resolvePeriod, type ResolvedPeriod } from '@/engine/period';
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
  lang: Lang; p: ResolvedPeriod; totals: MoneyTotals; categories: CategoryRow[]; shops: ShopRow[]; products: MoneyProductInput[]; household: boolean;
  scope?: Scope;
  /** Stored category names by key, for the categories Out has no row for. */
  names?: Record<string, string>;
}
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
  shops: MoneyShop[];
  products: MoneyProduct[];
  household: boolean;
  /** The Mine / Shared / All choice the figures and By category were read with ('all' without a household). */
  scope: Scope;
}

/** The note under the picker: an open period counts the one before it only as far as this one has come. */
export const compareNote = (p: ResolvedPeriod, lang: Lang): string | null => (p.open && p.compares ? t('compared-with-the-same-days-last-period', lang) : null);

/** Each product's change, counted like every other figure: an open period takes the one before it only to the same day. */
export const periodRisers = (input: AnalyticsInput, p: ResolvedPeriod): Riser[] => risers(input, 'product', input.current, p.open ? p.compare.end : null, Number.POSITIVE_INFINITY);

export function buildMoney(i: MoneyInput): MoneyModel {
  // Nothing to compare with: no chip and no change on any row.
  const change = (delta: number) => (i.p.compares ? delta : 0);
  const n = i.totals.now, b = i.totals.before;
  // The chips are whole euros: a change that rounds to nothing has none.
  const chip = (delta: number) => (Math.abs(change(delta)) < 50 ? null : deltaVsLastPeriod(formatCents(delta, { lang: i.lang, sign: 'plus', whole: true }), i.lang));
  // The shares are of what was spent, before the refunds: of Out itself a row could be more than 100 %.
  const spent = i.categories.reduce((a, c) => a + Math.max(0, c.cents), 0);
  const label = (key: string) => trStored(i.names?.[key] ?? i.categories.find((c) => c.key === key)?.label ?? key, i.lang);
  return {
    period: { label: periodLabel(i.p.window, i.lang, i.p.sel), compareNote: compareNote(i.p, i.lang), canPrev: i.p.canPrev, canNext: i.p.canNext, open: i.p.open },
    figures: { inCents: n.inCents, outCents: n.outCents, keptCents: n.keptCents, outFixedCents: n.outFixedCents, outVariableCents: n.outVariableCents, savedCents: n.savedCents },
    deltas: { in: chip(n.inCents - b.inCents), out: chip(n.outCents - b.outCents), kept: chip(n.keptCents - b.keptCents) },
    // A list shows what has something in this period; what fell to nothing is on What changed.
    categories: i.categories.filter((c) => c.cents !== 0).map((c) => ({
      key: c.key, label: trStored(c.label, i.lang), cents: c.cents, deltaCents: change(c.deltaCents), kind: c.kind, shareBps: c.cents > 0 ? Math.round((c.cents / spent) * 10000) : null,
    })),
    shops: i.shops.filter((s) => s.cents !== 0).map((s) => {
      const name = trName(s.name, i.lang);
      return { key: s.key, name: storeName(name, i.lang), badge: (name.trim()[0] ?? '?').toUpperCase(), categoryKey: s.categoryKey, categoryLabel: s.categoryKey ? label(s.categoryKey) : null, cents: s.cents, deltaCents: change(s.deltaCents) };
    }),
    products: [...i.products].sort((x, y) => y.totalCents - x.totalCents).map((p) => {
      const nameEn = p.nameEn ?? null, nameAr = p.nameAr ?? null;
      return {
        key: p.key, name: itemName({ name: p.label, canonicalName: p.label, nameEn, nameAr }, i.lang).main, nameEn, nameAr, categoryKey: p.categoryKey, categoryLabel: label(p.categoryKey),
        cents: p.totalCents, buys: p.count, buysLabel: p.count > 0 ? boughtTimes(p.count, i.lang) : null, deltaCents: change(p.deltaPrevCents), opensCategory: p.opensCategory ?? false,
      };
    }),
    household: i.household,
    scope: i.household ? i.scope ?? 'all' : 'all',
  };
}

export function useMoney() {
  const client = useQueryClient();
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const sel = usePeriod((s) => s.sel);
  const scope = usePeriod((s) => s.scope);
  return useQuery({
    queryKey: [qk.money, demo, state, lang, sel, scope, amsterdamDay(now)], meta: FORMATTED,
    // The day is in the key: the open period, and after payday which one it is, follow it without a write.
    // Stepping the period or a scope chip keeps the page up until the new figures are read, instead of blanking it.
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<MoneyModel> => {
      if (demo) return buildMoney({ lang, p: resolvePeriod(sel, demoPeriodEnv(now)), totals: demoTotals, categories: demoCategories, shops: demoShops, products: demoProducts(), household: DEMO_HOUSEHOLD, scope });
      const db = getDb();
      const env = await periodEnv(db, now);
      const p = resolvePeriod(sel, env);
      // Without a household the chips are hidden, so a choice made while there was one must not filter unseen.
      const household = await householdOn(db);
      const used = household ? scope : 'all';
      // Read once, for the shops and for the names.
      const [aliases, cats] = await Promise.all([aliasMap(db), categoryRows(db)]);
      // Shops and products are whole, whatever the choice (they come from documents, shared or not).
      const [totals, categories, shops, input] = await Promise.all([
        moneyTotals(db, p, used), categoryTotals(db, p, used), shopTotals(db, p, env.today, { aliases, categories: cats }),
        periodAnalytics(client, db, p, { demo, state, payday: env.payday, salaryDates: env.salaryDates }),
      ]);
      const moved = new Map(periodRisers(input, p).map((r) => [r.key, r.deltaCents]));
      const products = ranked(input, 'product', null, input.current).map((r) => ({
        key: r.key, label: r.label, categoryKey: r.categoryKey!, totalCents: r.totalCents, count: r.count, deltaPrevCents: moved.get(r.key) ?? 0, nameEn: r.nameEn, nameAr: r.nameAr,
      }));
      return buildMoney({ lang, p, totals, categories, shops, products, household, scope: used, names: namesOf(cats) });
    },
  });
}
