import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, getProduct } from '@/data/repos/analytics';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { resolveBySlug, titleFromSlug } from '@/lib/slug';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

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
}

export interface ProductInput {
  now: Date;
  lang: Lang;
  product: typeof demoAnalytics.product;
}

export function buildProduct(i: ProductInput, sub: string, productName: string): ProductModel {
  const p = i.product;
  return {
    // Outside demo the (empty) product has no name yet — fall back to the one resolved from the route.
    name: tr(p.name || productName, i.lang),
    sub: tr(p.sub || sub, i.lang),
    cents: p.cents,
    delta: tr(p.delta, i.lang),
    series: p.series,
    pattern: p.pattern.map(([k, v]) => [tr(k, i.lang), tr(v, i.lang)] as [string, string]),
    kiloprijsNuCents: p.kiloprijsNuCents,
    stores: p.stores,
  };
}

export function useProduct(subSlug: string, productSlug: string) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['product', demo, state, lang, subSlug, productSlug],
    queryFn: async (): Promise<ProductModel> => {
      const product = await getProduct(getDb(), subSlug, productSlug, demo);
      const sub = resolveBySlug(analyticsFor(demo).subcats, subSlug)?.name ?? titleFromSlug(subSlug);
      const productName = resolveBySlug(analyticsFor(demo).products, productSlug)?.name ?? titleFromSlug(productSlug);
      return buildProduct({ now, lang, product }, sub, productName);
    },
  });
}
