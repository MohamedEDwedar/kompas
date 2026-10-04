import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getGroceriesTree, getProduct, getProducts, type ProductDetail } from '@/data/repos/analytics';
import { getSetting } from '@/data/repos/settings';
import { cycleFor } from '@/engine/cycle';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr, trStored, trName, localizeText } from '@/i18n';
import { itemName } from '@/i18n/itemName';
import { resolveBySlug, titleFromSlug } from '@/lib/slug';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { analyticsInput } from './analyticsInput';
import { FORMATTED } from '@/lib/queryMeta';

export interface ProductModel {
  name: string;
  sub: string;
  cents: number;
  delta: string;
  series: number[];
  pattern: [string, string][];
  // "Kiloprijs nu" (pattern[2]) is a `MoneyText` amount in the prototype (`.t-amount`, not `.t-meta` like
  // every other pattern row) — kept as a separate cents field so the screen can render it with MoneyText
  // instead of the plain translated string pattern[2][1] already carries for the other four rows.
  kiloprijsNuCents: number;
  stores: typeof demoAnalytics.product.stores;
  // Phase 4: the product's most recent receipt line, for "Product of subcategorie corrigeren" (null in demo).
  latestItem: ProductDetail['latestItem'] | null;
}

export interface ProductInput {
  now: Date;
  lang: Lang;
  product: ProductDetail;
}

export function buildProduct(i: ProductInput, sub: string, productName: string): ProductModel {
  const p = i.product;
  return {
    // Outside demo the (empty) product has no name yet — fall back to the one resolved from the route.
    name: p.name ? itemName({ name: p.name, canonicalName: p.name, nameEn: p.nameEn ?? null, nameAr: p.nameAr ?? null }, i.lang).main : trName(productName, i.lang),
    sub: trStored(p.sub || sub, i.lang),
    cents: p.cents,
    delta: tr(p.delta, i.lang), // app-made English source text (analytics.ts): tr(), not the data path
    series: p.series,
    pattern: p.pattern.map(([k, v]) => [tr(k, i.lang), tr(v, i.lang)] as [string, string]),
    kiloprijsNuCents: p.kiloprijsNuCents,
    stores: p.stores.map((s) => ({ ...s, perKg: localizeText(s.perKg, i.lang) })), // a source-notation amount (analytics.ts)
    latestItem: p.latestItem ?? null,
  };
}

export function useProduct(subSlug: string, productSlug: string) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const client = useQueryClient();
  return useQuery({
    queryKey: [qk.product, demo, state, lang, subSlug, productSlug], meta: FORMATTED,
    queryFn: async (): Promise<ProductModel> => {
      const db = getDb();
      const stored = await getSetting<number>(db, 'payday');
      const cycle = cycleFor(stored ?? 1, now);
      // One load of the analytics input for the three reads below (it was loaded three times).
      const input = demo ? undefined : await analyticsInput(client, db, cycle, { demo, state, payday: stored });
      const [product, subcats, products] = await Promise.all([getProduct(db, subSlug, productSlug, demo, cycle, input), getGroceriesTree(db, cycle, demo, input), getProducts(db, subSlug, demo, cycle, input)]);
      const sub = resolveBySlug(subcats, subSlug)?.name ?? titleFromSlug(subSlug);
      const productName = resolveBySlug(products, productSlug)?.name ?? titleFromSlug(productSlug);
      return buildProduct({ now, lang, product }, sub, productName);
    },
  });
}
