import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, CHART_CYCLES, getCategorySeries } from '@/data/repos/analytics';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { trStored } from '@/i18n';
import { cycleFor } from '@/engine/cycle';
import { rawMonthYear } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// InsightsCategory's axis row under the 12-cycle chart (4-insights-settings.html, "Oct '25" … "Sep '26"):
// the window ends on the current cycle's month and starts 11 months earlier, both taken from the current
// cycle's end date, so demo and real installs label their own window. English source — the screen translates it.

export interface CategoryModel {
  label: string;
  spentCents: number;
  limitCents: number;
  cycle: { elapsed: number; days: number };
  series: number[];
  seriesMax: number;
  axisStart: string;
  axisEnd: string;
  medianCents: number | null;
  referenceCents: number | null;
  stores: typeof demoAnalytics.stores;
}

export interface CategoryInput {
  now: Date;
  lang: Lang;
  cycle: { elapsed: number; days: number; end: string };
  budgets: { key: string; label: string; spentCents: number; limitCents: number; medianCents: number | null; referenceCents: number | null }[];
  analytics: typeof demoAnalytics;
  demo?: boolean; // false: real series, whose chart maximum must also fit the median and Nibud lines
}

export function buildCategory(i: CategoryInput, key: string): CategoryModel | null {
  const b = i.budgets.find((x) => x.key === key);
  if (!b) return null;
  const series = key === 'boodschappen' ? i.analytics.groceries12 : i.analytics.fixedSeries;
  return {
    label: trStored(b.label, i.lang),
    spentCents: b.spentCents,
    limitCents: b.limitCents,
    cycle: { elapsed: i.cycle.elapsed, days: i.cycle.days },
    // Only Boodschappen has a demo 12-cycle series (InsightsCategory's own reference screen); other
    // categories fall back to the same fixed-costs series shape until Phase 4's real per-category query.
    series,
    // Outside demo the series is empty (final review I2); the max then only scales the median/reference
    // lines, so it takes their largest value instead of Math.max() of nothing (-Infinity).
    seriesMax: !series.length || i.demo === false
      ? Math.max(1, ...series, (b.medianCents ?? 0) / 100, (b.referenceCents ?? 0) / 100)
      : key === 'boodschappen' ? i.analytics.groceriesMax : Math.max(...series),
    axisStart: rawMonthYear(i.cycle.end, CHART_CYCLES - 1),
    axisEnd: rawMonthYear(i.cycle.end),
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
    queryKey: [qk.category, demo, state, lang, key], meta: FORMATTED,
    queryFn: async (): Promise<CategoryModel | null> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const [budgets, series] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getCategorySeries(db, key, demo, cycle)]);
      return buildCategory({ now, lang, demo, cycle: { elapsed: cycle.elapsed, days: cycle.days, end: cycle.end }, budgets, analytics: { ...analyticsFor(demo), [key === 'boodschappen' ? 'groceries12' : 'fixedSeries']: series } }, key);
    },
  });
}
