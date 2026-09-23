import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getProducts } from '@/data/repos/analytics';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface SubcategoryProductRow {
  name: string;
  buys: number;
  cents: number;
  delta: string;
  trend: 'up' | 'down' | 'flat';
}

export interface SubcategoryModel {
  sub: string;
  products: SubcategoryProductRow[];
}

export interface SubcategoryInput {
  now: Date;
  lang: Lang;
  products: typeof demoAnalytics.products;
}

export function buildSubcategory(i: SubcategoryInput, sub: string): SubcategoryModel {
  // delta is either a formatted amount (never mirrors per language, AGENTS.md §3) or the literal "nieuw"
  // (Aardbeien has no prior-period data) — tr() only actually translates the latter (task-5-fix1.md
  // ruling R7), same as name.
  return { sub: tr(sub, i.lang), products: i.products.map((p) => ({ ...p, name: tr(p.name, i.lang), delta: tr(p.delta, i.lang) })) };
}

export function useSubcategory(sub: string) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['subcategory', demo, state, lang, sub],
    queryFn: async (): Promise<SubcategoryModel> => {
      const products = await getProducts(getDb(), sub);
      return buildSubcategory({ now, lang, products }, sub);
    },
  });
}
