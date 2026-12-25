import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { demoCategories, demoLeaks, demoPeriodEnv, demoProducts, demoShops } from '@/data/demo/money';
import { analyticsFor } from '@/data/repos/analytics';
import { categoryRows, namesOf } from '@/data/repos/categories';
import { leakInputs } from '@/data/repos/leaks';
import { sharesAnything } from '@/data/repos/myShare';
import { categoryTotals, type CategoryRow } from '@/data/repos/money';
import { buildChanged, type ChangedRow } from '@/engine/changed';
import { ranked, type Riser } from '@/engine/itemAnalytics';
import { leakId, MIN_HABIT_VISITS, MIN_LEAK_VISITS, rankLeaks, SMALL_TREAT_CENTS, type LeakInput } from '@/engine/leaks';
import { resolvePeriod, type ResolvedPeriod } from '@/engine/period';
import { t, trName, trStored } from '@/i18n';
import { boughtTimes, leakKindsMeta, leakMeta, leaksRule, storeName } from '@/i18n/compose';
import { itemName } from '@/i18n/itemName';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { FORMATTED } from '@/lib/queryMeta';
import { aliasMap } from '@/services/stores/purchases';
import { shopTotals, type ShopRow } from '@/services/stores/shopTotals';
import { usePeriod } from '@/state/period';
import { useSession, type Lang } from '@/state/session';
import { periodAnalytics } from './analyticsInput';
import { qk } from './queryKeys';
import { compareNote, periodRisers } from './useMoney';
import { periodEnv, periodLabel } from './useResolvedPeriod';

export interface ChangedViewRow extends Omit<ChangedRow, 'meta'> {
  /** As the screen writes it: a shop isolated in Arabic, a product in the language. */
  name: string;
  badge: string;
  categoryLabel: string | null;
  /** A leak's "4 visits · usually € 12,50"; a product's "2× bought". */
  meta: string | null;
  /** Why a shop is a leak; the receipt kinds need no reason line. */
  why: string | null;
  /** A leak's colour; the other kinds are coloured by their category. */
  colorKey: string | null;
  /** The shop a shop row or a shop leak opens. */
  storeKey: string | null;
  /** Compare's "Last period" amount. */
  beforeCents: number | null;
  /** An "Other" product row opens its category. */
  opensCategory: boolean;
}
/** `rising` holds shops, then products (told apart by `kind`). A section with no row is left out with its header. */
export interface ChangedModel {
  /** The period these rows are of: its name, and whether it is the current payday period (the summary is about that one). */
  period: { label: string; current: boolean };
  compareNote: string | null; leaks: ChangedViewRow[]; rising: ChangedViewRow[]; compare: ChangedViewRow[]; leaksRule: string;
  /** Something is shared with the household: the categories count your share. */
  shares?: boolean;
}

export interface ChangedInput {
  lang: Lang; p: ResolvedPeriod;
  leaks: (LeakInput & { colorKey: string; storeKey?: string })[];
  shops: ShopRow[]; categories: CategoryRow[]; products: Riser[];
  names: Record<string, string>;
  /** Times bought this period, by product key. */
  buys: Record<string, number>;
  opensCategory?: string[];
  shares?: boolean;
}

export function buildChangedModel(i: ChangedInput): ChangedModel {
  const page = buildChanged(i);
  const view = (r: ChangedRow): ChangedViewRow => {
    const receiptKinds = r.reason === 'receipt-kinds';
    const shop = r.kind === 'shop' || (r.kind === 'leak' && !receiptKinds);
    const plain = shop ? trName(r.label, i.lang)
      : r.kind === 'product' ? itemName({ name: r.label, canonicalName: r.label, nameEn: r.nameEn ?? null, nameAr: r.nameAr ?? null }, i.lang).main
      : trStored(r.label, i.lang);
    const leak = r.kind === 'leak' ? i.leaks.find((l) => `leak:${leakId(l)}` === r.id) : undefined;
    const buys = r.kind === 'product' ? i.buys[r.key] ?? 0 : 0;
    const meta = r.meta ? (receiptKinds ? leakKindsMeta(r.meta.visits, i.lang) : leakMeta(r.meta.visits, r.meta.medianCents, i.lang)) : buys > 0 ? boughtTimes(buys, i.lang) : null;
    return {
      ...r,
      name: shop ? storeName(plain, i.lang) : plain,
      badge: (plain.trim()[0] ?? '?').toUpperCase(),
      categoryLabel: r.categoryKey ? trStored(i.names[r.categoryKey] ?? r.categoryKey, i.lang) : null,
      meta,
      why: r.reason === 'small-frequent' ? t('small-and-frequent-visits', i.lang) : r.reason === 'habit' ? t('a-habit-that-comes-back-often', i.lang) : null,
      colorKey: leak?.colorKey ?? null,
      storeKey: r.kind === 'shop' ? r.key : leak && !receiptKinds ? leak.storeKey ?? leak.key : null,
      beforeCents: r.kind === 'category' ? r.cents - r.deltaCents! : null,
      opensCategory: r.kind === 'product' && (i.opensCategory?.includes(r.key) ?? false),
    };
  };
  return {
    period: { label: periodLabel(i.p.window, i.lang, i.p.sel), current: i.p.sel.kind === 'cycle' && i.p.open },
    compareNote: compareNote(i.p, i.lang),
    // Nothing to compare with: only the leaks, which are this period's own. A custom range draws no leak line: its
    // earlier periods are payday periods, not ranges like it.
    leaks: page.leaks.map(view).map((r) => (i.p.sel.kind === 'range' ? { ...r, series: [] } : r)),
    rising: i.p.compares ? page.rising.map(view) : [], compare: i.p.compares ? page.compare.map(view) : [],
    leaksRule: leaksRule(MIN_LEAK_VISITS, SMALL_TREAT_CENTS, MIN_HABIT_VISITS, i.lang),
    shares: i.shares ?? false,
  };
}

function demoChanged(lang: Lang, p: ResolvedPeriod, state: string | null): ChangedModel {
  if (state === 'empty') return buildChangedModel({ lang, p, leaks: [], shops: [], categories: [], products: [], names: {}, buys: {} });
  const products = demoProducts();
  return buildChangedModel({
    shares: state === 'shared', lang, p, leaks: demoLeaks, shops: demoShops, categories: demoCategories,
    products: products.map((x) => ({ key: x.key, label: x.label, categoryKey: x.categoryKey, nameEn: x.nameEn, nameAr: x.nameAr, cents: x.totalCents, prevCents: x.totalCents - x.deltaPrevCents, deltaCents: x.deltaPrevCents })),
    names: Object.fromEntries(demoCategories.map((c) => [c.key, c.label])),
    buys: Object.fromEntries(products.map((x) => [x.key, x.count])),
    opensCategory: products.filter((x) => x.opensCategory).map((x) => x.key),
  });
}

/** What changed reads every row, whatever Money's Mine / Shared choice is: a choice made there never filters it unseen. */
export function useChanged() {
  const client = useQueryClient();
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const sel = usePeriod((s) => s.sel);
  return useQuery({
    queryKey: [qk.changed, demo, state, lang, sel, amsterdamDay(now)], meta: FORMATTED, placeholderData: keepPreviousData,
    queryFn: async (): Promise<ChangedModel> => {
      if (demo) return demoChanged(lang, resolvePeriod(sel, demoPeriodEnv(now)), state);
      const db = getDb();
      const env = await periodEnv(db, now);
      const p = resolvePeriod(sel, env);
      // Read once, for the shops, the leaks' identities and the names.
      const [aliases, cats] = await Promise.all([aliasMap(db), categoryRows(db)]);
      const names = namesOf(cats);
      const [leaks, shops, categories, input] = await Promise.all([
        leakInputs(db, env.payday, p.cycle, env.salaryDates, p.sel.kind === 'cycle'), shopTotals(db, p, env.today, { aliases, categories: cats }), categoryTotals(db, p, 'all'),
        periodAnalytics(client, db, p, { demo, state, payday: env.payday, salaryDates: env.salaryDates }),
      ]);
      const buys = Object.fromEntries(ranked(input, 'product', null, input.current).map((r) => [r.key, r.count]));
      // A shop has one identity: a leak is found per bank spelling, and is named and opened as its shop.
      const shopNames = new Map(shops.map((s) => [s.key, s.name]));
      const colors = analyticsFor(false).leaksColors;
      return buildChangedModel({
        shares: await sharesAnything(db), lang, p, shops, categories, names, buys,
        leaks: rankLeaks(leaks).map((l, n) => {
          const colorKey = colors[n % colors.length];
          if (l.kind === 'receipt-kinds') return { ...l, colorKey };
          const storeKey = aliases.resolve(l.key);
          return { ...l, storeKey, name: shopNames.get(storeKey) ?? l.name, colorKey };
        }),
        products: periodRisers(input, p),
      });
    },
  });
}
