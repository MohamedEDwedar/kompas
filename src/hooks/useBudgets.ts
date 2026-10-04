import { useQuery } from '@tanstack/react-query';
import { currentCycle } from '@/data/repos/engineInputs';
import { getDb } from '@/data/db';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { t, trStored } from '@/i18n';
import { nibudProfileLine, perPeriodRange } from '@/i18n/compose';
import { DEFAULT_PROFILE, getNibudProfile, type NibudProfile } from '@/data/repos/nibudProfile';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { cycleFor } from '@/engine/cycle';
import { paceStatus, elapsedFraction, type PaceStatus } from '@/engine/budget';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface BudgetTableRow {
  key: string;
  // What Sheet/BudgetEdit edits (§5.11): the budget's category and its raw figures.
  categoryId: number;
  referenceCents: number | null;
  medianCents: number | null;
  label: string;
  nibud: string;
  median: string;
  limit: string;
  // PlanBudgets' own PaceRuler row (Task 8 brief: `rulers[i] = <PaceRuler compact … />`) — the raw
  // figures the screen composes the ruler from, not pre-rendered here (rulers are the screen's job).
  spentCents: number;
  limitCents: number;
  status: PaceStatus;
}

export interface BudgetsModel {
  total: string;
  // Cycle progress (0-1), same as Today's `model.cycle.elapsed / model.cycle.days` — every row's ruler
  // tick sits at the same fraction, so it's one model field rather than duplicated per row.
  elapsed: number;
  rows: BudgetTableRow[];
  // "Nibud: alleen, € 2.000–2.750" → Sheet/NibudProfile (decision #7).
  nibudLine: string;
  profile: NibudProfile;
}

export interface BudgetsInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  payday: number;
  budgets: BudgetWithSpend[];
  cycle: { start: string; end: string };
  salaryDates?: string[]; // the early-salary snap, as the hook's cycle used it
  profile?: NibudProfile;
}

export function buildBudgets(i: BudgetsInput): BudgetsModel {
  // "€ 1.120 per periode · 24 aug – 23 sep" is the demo's own literal text (PlanHub row and PlanBudgets
  // meta share it) — see src/hooks/usePlan.ts's header comment: it doesn't reconcile with summing the
  // demo budgets' limitCents (€ 1.020). A real cycle sums its own budgets' limitCents instead (task-5-
  // fix2.md ruling W4).
  const total = i.demo
    ? t('eur-1-120-per-period-24-aug-23-sep', i.lang)
    : perPeriodRange(
        formatCents(i.budgets.reduce((a, b) => a + b.limitCents, 0), { lang: i.lang, whole: true }),
        formatDay(i.cycle.start, 'en'),
        formatDay(i.cycle.end, 'en'),
        i.lang,
      );
  const cycle = cycleFor(i.payday, i.now, i.salaryDates);
  const rows: BudgetTableRow[] = i.budgets.map((b) => ({
    key: b.key,
    categoryId: b.categoryId,
    referenceCents: b.referenceCents,
    medianCents: b.medianCents,
    label: trStored(b.label, i.lang),
    nibud: b.referenceCents != null ? formatCents(b.referenceCents, { lang: i.lang, whole: true }) : '—',
    median: b.medianCents != null ? formatCents(b.medianCents, { lang: i.lang, whole: true }) : '—',
    limit: formatCents(b.limitCents, { lang: i.lang, whole: true }),
    spentCents: b.spentCents,
    limitCents: b.limitCents,
    status: paceStatus(b.spentCents, b.limitCents, cycle),
  }));
  const profile = i.profile ?? DEFAULT_PROFILE;
  return { total, elapsed: elapsedFraction(cycle), rows, nibudLine: nibudProfileLine(profile.household, profile.band, i.lang), profile };
}

export function useBudgets() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.budgets, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<BudgetsModel> => {
      const db = getDb();
      const { cycle, payday: pd, salaryDates } = await currentCycle(db, now, { demo });
      const payday = pd ?? 1;
      const [budgets, profile] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getNibudProfile(db)]);
      return buildBudgets({ now, lang, demo, payday, budgets, cycle: { start: cycle.start, end: cycle.end }, salaryDates, profile });
    },
  });
}
