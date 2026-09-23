import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getCategorySeries } from '@/data/repos/analytics';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface CategoryModel {
  label: string;
  spentCents: number;
  limitCents: number;
  series: number[];
  seriesMax: number;
  medianCents: number | null;
  referenceCents: number | null;
  stores: typeof demoAnalytics.stores;
}

export interface CategoryInput {
  now: Date;
  lang: Lang;
  budgets: { key: string; label: string; spentCents: number; limitCents: number; medianCents: number | null; referenceCents: number | null }[];
  analytics: typeof demoAnalytics;
}

export function buildCategory(i: CategoryInput, key: string): CategoryModel | null {
  const b = i.budgets.find((x) => x.key === key);
  if (!b) return null;
  return {
    label: tr(b.label, i.lang),
    spentCents: b.spentCents,
    limitCents: b.limitCents,
    // Only Boodschappen has a demo 12-cycle series (InsightsCategory's own reference screen); other
    // categories fall back to the same fixed-costs series shape until Phase 4's real per-category query.
    series: key === 'boodschappen' ? i.analytics.groceries12 : i.analytics.fixedSeries,
    seriesMax: key === 'boodschappen' ? i.analytics.groceriesMax : Math.max(...i.analytics.fixedSeries),
    medianCents: b.medianCents,
    referenceCents: b.referenceCents,
    stores: key === 'boodschappen' ? i.analytics.stores : [],
  };
}

export function useCategory(key: string) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['category', demo, state, lang, key],
    queryFn: async (): Promise<CategoryModel | null> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const [budgets, series] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getCategorySeries(db, key)]);
      return buildCategory({ now, lang, budgets, analytics: { ...demoAnalytics, [key === 'boodschappen' ? 'groceries12' : 'fixedSeries']: series } }, key);
    },
  });
}
