import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getComparison } from '@/data/repos/analytics';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { formatCents } from '@/lib/money';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export type CompareMode = 'previous' | 'year' | 'median';

export interface CompareCell { text: string; tone: 'tight' | 'fine' | 'ink-2' }

export interface CompareRow {
  key: string;
  label: string;
  current: string;
  previous: string;
  delta: CompareCell;
}

export interface CompareModel {
  rows: CompareRow[];
  totals: { a: string; b: string; delta: CompareCell };
}

export interface CompareInput {
  now: Date;
  lang: Lang;
  budgets: BudgetWithSpend[];
  analytics: typeof demoAnalytics;
}

function deltaCell(deltaCents: number, lang: Lang): CompareCell {
  if (deltaCents === 0) return { text: '—', tone: 'ink-2' };
  return { text: formatCents(deltaCents, { sign: 'plus', whole: true }), tone: deltaCents > 0 ? 'tight' : 'fine' };
}

// prototype/parts/7b-extra-js.html only wires "previous period" (PREV) — the Segmented control's other
// two options ("same month last year", "median 6") have no computed table in the prototype JS, so `mode`
// is accepted (repos/analytics.ts's getComparison signature) but the demo always compares against `prev`.
export function buildCompare(i: CompareInput, _mode: CompareMode): CompareModel {
  const rows: CompareRow[] = i.budgets.map((b) => {
    const previousCents = i.analytics.prev[b.key] ?? 0;
    const deltaCents = b.spentCents - previousCents;
    return {
      key: b.key,
      label: tr(b.label, i.lang),
      current: formatCents(b.spentCents, { whole: true }),
      previous: formatCents(previousCents, { whole: true }),
      delta: deltaCell(deltaCents, i.lang),
    };
  });

  // Totals row is the prototype's own literal text (see useInsights.ts's header comment); it doesn't
  // reconcile with summing PREV (€ 582, not € 522).
  const a = i.analytics.variableHeadlineCents;
  const b = i.analytics.variablePrevHeadlineCents;
  return {
    rows,
    totals: { a: formatCents(a, { whole: true }), b: formatCents(b, { whole: true }), delta: deltaCell(a - b, i.lang) },
  };
}

export function useCompare(mode: CompareMode = 'previous') {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['compare', demo, state, lang, mode],
    queryFn: async (): Promise<CompareModel> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const [budgets, prev] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getComparison(db, cycle, mode)]);
      return buildCompare({ now, lang, budgets, analytics: { ...demoAnalytics, prev } }, mode);
    },
  });
}
