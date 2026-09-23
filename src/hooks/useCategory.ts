import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, getCategorySeries } from '@/data/repos/analytics';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

// InsightsCategory's axis row under the 12-cycle chart (4-insights-settings.html:42) — the prototype
// hand-authors these two window-endpoint labels; no real 12-month rolling window exists before Phase 4
// (same "literal demo value" status as buildInsights' variableHeadlineCents). Raw Dutch, like every
// other *Nl field elsewhere in this module — the screen tr()s it, same as ReceiptDetail/TransactionDetail
// do for their own hook-supplied raw labels.
const AXIS_START_NL = "okt '25";
const AXIS_END_NL = "sep '26";

export interface CategoryModel {
  label: string;
  spentCents: number;
  limitCents: number;
  cycle: { elapsed: number; days: number };
  series: number[];
  seriesMax: number;
  axisStartNl: string;
  axisEndNl: string;
  medianCents: number | null;
  referenceCents: number | null;
  stores: typeof demoAnalytics.stores;
}

export interface CategoryInput {
  now: Date;
  lang: Lang;
  cycle: { elapsed: number; days: number };
  budgets: { key: string; label: string; spentCents: number; limitCents: number; medianCents: number | null; referenceCents: number | null }[];
  analytics: typeof demoAnalytics;
}

export function buildCategory(i: CategoryInput, key: string): CategoryModel | null {
  const b = i.budgets.find((x) => x.key === key);
  if (!b) return null;
  const series = key === 'boodschappen' ? i.analytics.groceries12 : i.analytics.fixedSeries;
  return {
    label: tr(b.label, i.lang),
    spentCents: b.spentCents,
    limitCents: b.limitCents,
    cycle: i.cycle,
    // Only Boodschappen has a demo 12-cycle series (InsightsCategory's own reference screen); other
    // categories fall back to the same fixed-costs series shape until Phase 4's real per-category query.
    series,
    // Outside demo the series is empty (final review I2); the max then only scales the median/reference
    // lines, so it takes their largest value instead of Math.max() of nothing (-Infinity).
    seriesMax: !series.length ? Math.max(1, (b.medianCents ?? 0) / 100, (b.referenceCents ?? 0) / 100) : key === 'boodschappen' ? i.analytics.groceriesMax : Math.max(...series),
    axisStartNl: AXIS_START_NL,
    axisEndNl: AXIS_END_NL,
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
      const [budgets, series] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getCategorySeries(db, key, demo)]);
      return buildCategory({ now, lang, cycle: { elapsed: cycle.elapsed, days: cycle.days }, budgets, analytics: { ...analyticsFor(demo), [key === 'boodschappen' ? 'groceries12' : 'fixedSeries']: series } }, key);
    },
  });
}
