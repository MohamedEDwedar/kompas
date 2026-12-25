import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { demoCategories, demoPrices, demoProduct, demoProducts } from '@/data/demo/money';
import { categoryNames } from '@/data/repos/categories';
import { productPrices, type ItemLine } from '@/engine/itemAnalytics';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { t, tr, trName, trStored } from '@/i18n';
import { priceOn, storeName, timesPerPeriod } from '@/i18n/compose';
import { itemName } from '@/i18n/itemName';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useClock } from '@/lib/clock';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay, rawDayMonth, rawMonthYear } from '@/lib/dates';
import { FORMATTED } from '@/lib/queryMeta';
import { lineShops } from '@/services/stores/lineShops';
import { useSession, type Lang } from '@/state/session';
import { periodAnalytics } from './analyticsInput';
import { qk } from './queryKeys';
import { cycleEnv } from './useResolvedPeriod';
import config from '../../config/prices.json';

type Unit = 'kg' | 'l' | 'pc';
const UNIT_ID: Record<Unit, string> = { kg: 'per-kg', l: 'per-litre', pc: 'per-piece' };
// One colour per shop, in list order.
const SHOP_COLORS = [CATEGORY_KEY.groceries, CATEGORY_KEY.delivery, CATEGORY_KEY.transport, CATEGORY_KEY.clothing, CATEGORY_KEY.eatingOut];

export interface ProductShop {
  /** The store key, for storeHref. */
  key: string;
  name: string;
  badge: string;
  colorKey: string;
  /** The latest price, per `unit` (per line when null), and the day of it: "Price on 10 Sep". */
  cents: number;
  unit: Unit | null;
  unitLabel: string | null;
  dateLabel: string;
  cheapest: boolean;
  /** Price over time: the first price with its month ("Apr '26"), and every period's price, oldest first. */
  fromMonth: string;
  fromCents: number;
  points: number[];
}
/** No shop: the page shows "No prices yet" (and no Bought row when `boughtLabel` is null). */
export interface ProductModel { title: string; categoryKey: string | null; categoryLabel: string | null; shops: ProductShop[]; boughtLabel: string | null }

interface ShopInput { key: string; name: string; unit: Unit | null; latestUnitCents: number; latestDate: string; doubted?: boolean; fromDate: string; fromCents: number; points: number[] }

/** `oldest`: the first day (yyyy-MM-dd) of which a price still counts as one of now. */
function buildShops(shops: ShopInput[], mainUnit: Unit | null, cheapest: string | null, lang: Lang, oldest = ''): ProductShop[] {
  // "Cheapest now" says something only when another shop sells it by the same unit, at a price of now that is not doubted.
  const compared = shops.filter((s) => s.unit === mainUnit && !s.doubted && s.latestDate >= oldest).length > 1;
  return shops.map((s, n) => {
    const name = trName(s.name, lang);
    return {
      key: s.key, name: storeName(name, lang), badge: (name.trim()[0] ?? '?').toUpperCase(), colorKey: SHOP_COLORS[n % SHOP_COLORS.length],
      cents: s.latestUnitCents, unit: s.unit, unitLabel: s.unit ? t(UNIT_ID[s.unit], lang) : null, dateLabel: priceOn(rawDayMonth(s.latestDate), lang),
      cheapest: compared && s.key === cheapest, fromMonth: tr(rawMonthYear(s.fromDate), lang), fromCents: s.fromCents, points: s.points,
    };
  });
}

/** The product a key names, "name:category" (that category only) or the bare name, and its lines. */
function productLines(items: ItemLine[], key: string) {
  const lines = items.filter((l) => l.productName != null && (key === l.productName || key === `${l.productName}:${l.categoryKey}`));
  const latest = lines.reduce<ItemLine | undefined>((a, l) => (!a || l.date > a.date ? l : a), undefined);
  return { lines, latest };
}

/** A key is a product's name, or "name:category" where the name is bought under two categories. */
function splitKey(key: string, categories: Record<string, string>): { name: string; category: string | null } {
  const at = key.lastIndexOf(':');
  const category = key.slice(at + 1);
  return at > 0 && categories[category] ? { name: key.slice(0, at), category } : { name: key, category: null };
}

// The frames draw one product page, Milk's: every other product has its name, its category and no prices.
function demoModel(key: string, lang: Lang, empty: boolean): ProductModel {
  const names = Object.fromEntries(demoCategories.map((c) => [c.key, c.label]));
  const found = demoProducts().find((x) => x.key === key);
  const split = splitKey(key, names);
  const name = found?.label ?? split.name;
  const category = found?.categoryKey ?? split.category;
  const priced = !empty && found?.nameEn === demoProduct.name;
  return {
    title: itemName({ name, canonicalName: name, nameEn: found?.nameEn ?? null, nameAr: found?.nameAr ?? null }, lang).main,
    categoryKey: category,
    categoryLabel: category ? trStored(names[category] ?? category, lang) : null,
    shops: priced ? buildShops(demoPrices, 'l', 'albert heijn', lang) : [],
    boughtLabel: priced ? timesPerPeriod(demoProduct.buysPerCycle, lang) : null,
  };
}

/**
 * A product's price in each shop over this period and the twelve before it, whatever period Money shows: the page has no
 * picker, and "Cheapest now" and "× per period" are about today.
 */
export function useProductPrices(productKey: string) {
  const client = useQueryClient();
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.productPrices, demo, state, lang, productKey, amsterdamDay(now)], meta: FORMATTED,
    queryFn: async (): Promise<ProductModel> => {
      if (demo) return demoModel(productKey, lang, state === 'empty');
      const db = getDb();
      const env = await cycleEnv(db, now);
      const p = resolvePeriod(THIS_PERIOD, env);
      const [input, categories] = await Promise.all([
        periodAnalytics(client, db, p, { demo, state, payday: env.payday, salaryDates: env.salaryDates }), categoryNames(db),
      ]);
      const found = productLines(input.items, productKey);
      const shopped = await lineShops(db, found.lines);
      // The cached input is shared with other screens: the shops' identities go into a copy.
      const byLine = new Map(found.lines.map((l, n) => [l, shopped.lines[n]]));
      const oldest = addDays(amsterdamDay(now), -config.limits.receiptMaxAgeDays); // as long as a receipt's price counts on a shopping list
      const prices = productPrices({ ...input, items: input.items.map((l) => byLine.get(l) ?? l) }, productKey, oldest);
      const { latest } = found;
      // Nothing bought in these periods: the key still says what the product is.
      const split = splitKey(productKey, categories);
      const name = latest?.productName ?? split.name;
      const category = latest?.categoryKey ?? split.category;
      const shops = prices.shops.map((s): ShopInput => {
        const first = s.series[0];
        // The month of the first price: the earliest of that shop's buys in the first period that has one.
        const fromDate = shopped.lines
          .filter((l) => l.store === s.store && l.cycleIdx === first.cycleIdx && l.lineTotalCents > 0 && (l.quantityNorm != null && l.quantityNorm > 0 ? l.unitNorm : null) === s.unit)
          .reduce((a, l) => (l.date < a ? l.date : a), s.latestDate);
        return { key: s.store, name: shopped.names[s.store] ?? s.store, unit: s.unit, latestUnitCents: s.latestUnitCents!, latestDate: s.latestDate, doubted: s.doubted, fromDate, fromCents: first.unitCents, points: s.series.map((x) => x.unitCents) };
      });
      return {
        title: itemName({ name, canonicalName: name, nameEn: prices.nameEn, nameAr: prices.nameAr }, lang).main,
        categoryKey: category,
        categoryLabel: category ? trStored(categories[category] ?? category, lang) : null,
        shops: buildShops(shops, prices.unit, prices.cheapest, lang, oldest),
        boughtLabel: prices.buysPerCycle > 0 ? timesPerPeriod(prices.buysPerCycle, lang) : null,
      };
    },
  });
}
