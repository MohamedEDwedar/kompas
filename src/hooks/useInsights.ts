import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { rawMonthYear } from '@/lib/dates';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, getDonut, getHealthSeries, healthEmptyReason, getLeaks, getReceiptCount, getVariableTrend } from '@/data/repos/analytics';
import { currentCycle } from '@/data/repos/engineInputs';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { demoAnalytics } from '@/data/demo/analytics';
import { buildLeaks, type LeaksModel } from './useLeaks';
import { buildHealth, type HealthCardModel } from './useHealth';
import { trStored } from '@/i18n';
import { receiptCount } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import type { Cycle } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface InsightsBarPair {
  key: string;
  label: string;
  colorKey: string;
  plannedFraction: number;
  actualFraction: number;
  over: boolean;
  spentCents: number;
  limitCents: number;
}

export interface InsightsModel {
  variableCents: number;
  deltaCents: number;
  cycle: { start: string; end: string };
  barPairs: InsightsBarPair[];
  donut: { slices: typeof demoAnalytics.donut; centerTop: string; centerBottom: string };
  online: { cents: number; pct: number; breakdown: string };
  leaks: LeaksModel['rows'];
  health: HealthCardModel[];
  /** Why `health` is empty (outside demo): no payday, or no booking yet. */
  healthEmpty?: 'payday' | 'data' | null;
  // Trend card: the last twelve cycles' variable spend in euros, its median line and the month axis
  // (Dutch source labels, translated at render like InsightsCategory's). Null without history.
  trend: { values: number[]; max: number; median: number; axisStart: string; axisEnd: string } | null;
}

export interface InsightsInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  cycle: Pick<Cycle, 'start' | 'end'>;
  budgets: BudgetWithSpend[];
  analytics: typeof demoAnalytics;
  receiptsN: number;
  healthEmpty?: InsightsModel['healthEmpty'];
}

// The Insights overview's own "Variabel deze periode € 642 · + € 120" headline is literal prototype text
// (prototype/parts/4-insights-settings.html:6) that doesn't reconcile with summing BUDGETS.spent
// (€ 642,70) — see src/data/demo/analytics.ts's header comment on `variableHeadlineCents`.
export function buildInsights(i: InsightsInput): InsightsModel {
  const groceries = i.budgets.find((b) => b.key === CATEGORY_KEY.groceries);
  const barPairs: InsightsBarPair[] = i.budgets.map((b) => {
    const max = Math.max(b.limitCents, b.spentCents) || 1;
    return {
      key: b.key,
      label: trStored(b.label, i.lang),
      colorKey: b.key,
      plannedFraction: b.limitCents / max,
      actualFraction: b.spentCents / max,
      over: b.spentCents > b.limitCents,
      spentCents: b.spentCents,
      limitCents: b.limitCents,
    };
  });

  // The overview's 3-row leak preview (renderInsights()'s `LEAKS.slice(0,3).map(leakRow)`) always shows
  // the *same* rows as the full Leaks screen's own top of its list — reuses buildLeaks (name/meta
  // translation, demo-vs-ranked ordering) instead of re-deriving that here, then takes the first three.
  const leaks = buildLeaks({ now: i.now, lang: i.lang, leaks: i.analytics.leaks, colors: i.analytics.leaksColors, demo: i.demo }).rows.slice(0, 3);
  // Health cards are identical to InsightsHealth's own (buildHealth translates label/meaning and keeps
  // tone/glyph separate) — reused rather than duplicating that translation here.
  const health = buildHealth({ now: i.now, lang: i.lang, cards: i.analytics.health });

  // Outside demo (final review I2) the headline is the real variable spend, with no previous period to
  // compare against yet (deltaCents 0 hides the chip), never the demo literal.
  return {
    variableCents: i.demo ? i.analytics.variableHeadlineCents : i.budgets.reduce((s, b) => s + b.spentCents, 0),
    deltaCents: i.demo ? i.analytics.variableHeadlineCents - i.analytics.variablePrevHeadlineCents : 0,
    cycle: { start: i.cycle.start, end: i.cycle.end },
    barPairs,
    donut: {
      slices: i.analytics.donut,
      centerTop: formatCents(groceries?.spentCents ?? 0, { lang: i.lang, whole: true }),
      centerBottom: receiptCount(i.receiptsN, i.lang),
    },
    online: { cents: i.analytics.online.cents, pct: i.analytics.online.pct, breakdown: trStored(i.analytics.online.breakdown, i.lang) },
    leaks,
    health,
    healthEmpty: i.healthEmpty,
    trend: i.analytics.variable12.length
      ? { values: i.analytics.variable12, max: i.analytics.variableMax, median: i.analytics.variableMedian, axisStart: rawMonthYear(i.cycle.end, i.analytics.variable12.length - 1), axisEnd: rawMonthYear(i.cycle.end) }
      : null,
  };
}

export function useInsights() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.insights, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<InsightsModel> => {
      const db = getDb();
      const { cycle, salaryDates } = await currentCycle(db, now, { demo });
      const [budgets, donutSlices, leaks, receiptsN, health, trend] = await Promise.all([
        listBudgetsWithSpend(db, cycle.start, cycle.end),
        getDonut(db, cycle, demo),
        getLeaks(db, cycle, demo, salaryDates),
        getReceiptCount(db, cycle, demo),
        getHealthSeries(db, demo, cycle),
        getVariableTrend(db, cycle, demo, salaryDates),
      ]);
      return buildInsights({ now, lang, demo, cycle, budgets, analytics: { ...analyticsFor(demo), donut: donutSlices, leaks, health, ...trend }, receiptsN, healthEmpty: demo ? null : healthEmptyReason(health, cycle) });
    },
  });
}
