import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, CHART_CYCLES, getCategorySeries } from '@/data/repos/analytics';
import { currentCycle } from '@/data/repos/engineInputs';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { categoryRows } from '@/data/repos/categories';
import { categorySpendMany } from '@/data/repos/cycleBatch';
import { categoryAndUnbanked, categoryOutMany, categoryTotals } from '@/data/repos/money';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { demoCategories } from '@/data/demo/money';
import { demoAnalytics } from '@/data/demo/analytics';
import { trStored } from '@/i18n';
import { amsterdamDay, rawMonthYear } from '@/lib/dates';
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
  /** null for a category without a budget: the page shows what was spent, with no limit. */
  limitCents: number | null;
  cycle: { elapsed: number; days: number };
  series: number[];
  seriesMax: number;
  axisStart: string;
  axisEnd: string;
  medianCents: number | null;
  referenceCents: number | null;
  stores: typeof demoAnalytics.stores;
  /** Its budget's spend is not its Money row, and cash or an order paid later is the reason: the page says so (Screen/InsightsCategory-Differs). */
  differs?: boolean;
}

export interface CategoryInput {
  now: Date;
  lang: Lang;
  cycle: { elapsed: number; days: number; end: string };
  budgets: { key: string; label: string; spentCents: number; limitCents: number; medianCents: number | null; referenceCents: number | null }[];
  /** The page's own category when it has no budget. */
  plain?: { key: string; label: string; spentCents: number };
  analytics: typeof demoAnalytics;
  /** For a category with a budget: its Money row of this period, and the cash and orders paid later that only the budget counts. */
  money?: { moneyCents: number; unbankedCents: number };
  demo?: boolean; // false: real series, whose chart maximum must also fit the median and Nibud lines
}

export function buildCategory(i: CategoryInput, key: string): CategoryModel | null {
  const b = i.budgets.find((x) => x.key === key)
    ?? (i.plain?.key === key ? { ...i.plain, limitCents: null, medianCents: null, referenceCents: null } : undefined);
  if (!b) return null;
  const series = key === CATEGORY_KEY.groceries ? i.analytics.groceries12 : i.analytics.fixedSeries;
  return {
    label: trStored(b.label, i.lang),
    spentCents: b.spentCents,
    limitCents: b.limitCents,
    cycle: { elapsed: i.cycle.elapsed, days: i.cycle.days },
    // Only Boodschappen has a demo 12-cycle series (InsightsCategory's own reference screen); other
    // categories read their own real series (getCategorySeries).
    series,
    // Outside demo the series is empty (final review I2); the max then only scales the median/reference
    // lines, so it takes their largest value instead of Math.max() of nothing (-Infinity).
    seriesMax: !series.length || i.demo === false
      ? Math.max(1, ...series, (b.medianCents ?? 0) / 100, (b.referenceCents ?? 0) / 100)
      : key === CATEGORY_KEY.groceries ? i.analytics.groceriesMax : Math.max(...series),
    axisStart: rawMonthYear(i.cycle.end, CHART_CYCLES - 1),
    axisEnd: rawMonthYear(i.cycle.end),
    medianCents: b.medianCents,
    referenceCents: b.referenceCents,
    stores: key === CATEGORY_KEY.groceries ? i.analytics.stores : [],
    ...(b.limitCents != null && i.money && i.money.moneyCents !== b.spentCents && i.money.unbankedCents > 0 && { differs: true }),
  };
}

export function useCategory(key: string) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    // The day is in the key: the open period, its elapsed days and the last bar follow it without a write.
    queryKey: [qk.category, demo, state, lang, key, amsterdamDay(now)], meta: FORMATTED,
    queryFn: async (): Promise<CategoryModel | null> => {
      const db = getDb();
      const { cycle, payday, salaryDates } = await currentCycle(db, now, { demo });
      const budgets = await listBudgetsWithSpend(db, cycle.start, cycle.end);
      // Without a budget the page is the category's Money row, headline and bars; with one, the budget's own spend.
      const budgeted = budgets.some((b) => b.key === key);
      const series = await getCategorySeries(db, key, demo, cycle, salaryDates, budgeted ? categorySpendMany : categoryOutMany);
      // The budget counts cash and orders in full, the Money row what left the account: the page says so when that makes them differ (the demo in its own frame).
      const money = !budgeted ? undefined : demo ? (state === 'differs' ? { moneyCents: 0, unbankedCents: 1 } : undefined) : await categoryAndUnbanked(db, cycle, key);
      let plain: CategoryInput['plain'];
      if (!budgeted) {
        const found = (await categoryRows(db)).find((c) => c.key === key);
        if (found) {
          // Demo: the figure of the Money frame.
          const rows = demo ? demoCategories : await categoryTotals(db, resolvePeriod(THIS_PERIOD, { payday, today: amsterdamDay(now), salaryDates, firstBooking: null }), 'all');
          plain = { key, label: found.name, spentCents: rows.find((c) => c.key === key)?.cents ?? 0 };
        }
      }
      return buildCategory({ now, lang, demo, plain, money, cycle: { elapsed: cycle.elapsed, days: cycle.days, end: cycle.end }, budgets, analytics: { ...analyticsFor(demo), [key === CATEGORY_KEY.groceries ? 'groceries12' : 'fixedSeries']: series } }, key);
    },
  });
}
