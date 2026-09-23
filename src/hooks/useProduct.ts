import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getProduct } from '@/data/repos/analytics';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface ProductModel {
  name: string;
  sub: string;
  cents: number;
  delta: string;
  series: number[];
  pattern: [string, string][];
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
    name: tr(p.name, i.lang),
    sub: tr(p.sub, i.lang),
    cents: p.cents,
    delta: tr(p.delta, i.lang),
    series: p.series,
    pattern: p.pattern.map(([k, v]) => [tr(k, i.lang), tr(v, i.lang)] as [string, string]),
    stores: p.stores,
  };
}

export function useProduct(sub: string, productName: string) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['product', demo, state, lang, sub, productName],
    queryFn: async (): Promise<ProductModel> => {
      const product = await getProduct(getDb(), sub, productName);
      return buildProduct({ now, lang, product }, sub, productName);
    },
  });
}
