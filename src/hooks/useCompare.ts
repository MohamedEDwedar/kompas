import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, getComparison } from '@/data/repos/analytics';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { trStored } from '@/i18n';
import { cycleRange } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { cycleContaining, cycleFor, type Cycle } from '@/engine/cycle';
import { listSalaryDates } from '@/data/repos/engineInputs';
import { addDays } from '@/lib/dateMath';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { analyticsInput } from './analyticsInput';
import { FORMATTED } from '@/lib/queryMeta';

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
  currentRangeLabel: string;
  previousRangeLabel: string;
  rows: CompareRow[];
  totals: { a: string; b: string; delta: CompareCell };
}

export interface CompareInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  cycle: Cycle;
  previousCycle: Cycle;
  budgets: BudgetWithSpend[];
  analytics: typeof demoAnalytics;
}

function deltaCell(deltaCents: number, lang: Lang): CompareCell {
  if (deltaCents === 0) return { text: '—', tone: 'ink-2' };
  return { text: formatCents(deltaCents, { lang, sign: 'plus', whole: true }), tone: deltaCents > 0 ? 'tight' : 'fine' };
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
      label: trStored(b.label, i.lang),
      current: formatCents(b.spentCents, { lang: i.lang, whole: true }),
      previous: formatCents(previousCents, { lang: i.lang, whole: true }),
      delta: deltaCell(deltaCents, i.lang),
    };
  });

  // Demo: the totals row is the prototype's own literal text (see useInsights.ts's header comment); it
  // doesn't reconcile with summing PREV (€ 582, not € 522). Outside demo (final review I2) it sums the
  // real rows, never the demo literal.
  const a = i.demo ? i.analytics.variableHeadlineCents : i.budgets.reduce((s, x) => s + x.spentCents, 0);
  const b = i.demo ? i.analytics.variablePrevHeadlineCents : i.budgets.reduce((s, x) => s + (i.analytics.prev[x.key] ?? 0), 0);
  return {
    currentRangeLabel: cycleRange(formatDay(i.cycle.start, 'en'), formatDay(i.cycle.end, 'en'), i.lang),
    previousRangeLabel: cycleRange(formatDay(i.previousCycle.start, 'en'), formatDay(i.previousCycle.end, 'en'), i.lang),
    rows,
    totals: { a: formatCents(a, { lang: i.lang, whole: true }), b: formatCents(b, { lang: i.lang, whole: true }), delta: deltaCell(a - b, i.lang) },
  };
}

export function useCompare(mode: CompareMode = 'previous') {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const client = useQueryClient();
  return useQuery({
    queryKey: [qk.compare, demo, state, lang, mode], meta: FORMATTED,
    queryFn: async (): Promise<CompareModel> => {
      const db = getDb();
      const stored = await getSetting<number>(db, 'payday');
      const payday = stored ?? 1;
      const dates = demo ? undefined : await listSalaryDates(db);
      const cycle = cycleFor(payday, now, dates);
      const input = demo ? undefined : await analyticsInput(client, db, cycle, { demo, state, payday: stored });
      // The cycle holding the day before this one starts (never overflows a short month, keeps the early-salary snap).
      const previousCycle = cycleContaining(payday, addDays(cycle.start, -1), dates);
      const [budgets, prev] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getComparison(db, cycle, mode, demo, input)]);
      return buildCompare({ now, lang, demo, cycle, previousCycle, budgets, analytics: { ...analyticsFor(demo), prev } }, mode);
    },
  });
}
