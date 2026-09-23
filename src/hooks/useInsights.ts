import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getDonut, getLeaks } from '@/data/repos/analytics';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import type { LeakInput } from '@/engine/leaks';
import { tr } from '@/i18n';
import { receiptCount } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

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
  barPairs: InsightsBarPair[];
  donut: { slices: typeof demoAnalytics.donut; centerTop: string; centerBottom: string };
  online: typeof demoAnalytics.online;
  leaks: LeakInput[];
  health: typeof demoAnalytics.health;
}

export interface InsightsInput {
  now: Date;
  lang: Lang;
  budgets: BudgetWithSpend[];
  analytics: typeof demoAnalytics;
}

// The Insights overview's own "Variabel deze periode € 642 · + € 120" headline is literal prototype text
// (prototype/parts/4-insights-settings.html:6) that doesn't reconcile with summing BUDGETS.spent
// (€ 642,70) — see src/data/demo/analytics.ts's header comment on `variableHeadlineCents`.
export function buildInsights(i: InsightsInput): InsightsModel {
  const groceries = i.budgets.find((b) => b.key === 'boodschappen');
  const barPairs: InsightsBarPair[] = i.budgets.map((b) => {
    const max = Math.max(b.limitCents, b.spentCents) || 1;
    return {
      key: b.key,
      label: tr(b.label, i.lang),
      colorKey: b.key,
      plannedFraction: b.limitCents / max,
      actualFraction: b.spentCents / max,
      over: b.spentCents > b.limitCents,
      spentCents: b.spentCents,
      limitCents: b.limitCents,
    };
  });

  return {
    variableCents: i.analytics.variableHeadlineCents,
    deltaCents: i.analytics.variableHeadlineCents - i.analytics.variablePrevHeadlineCents,
    barPairs,
    donut: {
      slices: i.analytics.donut,
      centerTop: formatCents(groceries?.spentCents ?? 0, { whole: true }),
      // "7 bonnen" is the prototype's own literal receipt count for the demo period — Phase 4's real
      // receipt-per-category query replaces this once it exists.
      centerBottom: receiptCount(7, i.lang),
    },
    online: i.analytics.online,
    leaks: i.analytics.leaks.slice(0, 3),
    health: i.analytics.health,
  };
}

export function useInsights() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['insights', demo, state, lang],
    queryFn: async (): Promise<InsightsModel> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const [budgets, donutSlices, leaks] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getDonut(db, cycle), getLeaks(db, cycle)]);
      return buildInsights({ now, lang, budgets, analytics: { ...demoAnalytics, donut: donutSlices, leaks } });
    },
  });
}
