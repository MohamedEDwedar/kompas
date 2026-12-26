import { useQuery } from '@tanstack/react-query';
import type { GoalEditRow } from '@/components/sheets/GoalEdit';
import { getDb } from '@/data/db';
import { listGoals, type GoalRow } from '@/data/repos/goals';
import { t, trStored } from '@/i18n';
import { afterBufferNote, ofTargetPct, perMonthOnTrack, savingUntil } from '@/i18n/compose';
import { currentCycle } from '@/data/repos/engineInputs';
import { plannedSavedCents, type PlannedSaving } from '@/engine/savings';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { shareView, type Marker } from '@/sharing/markers';
import { markerView, type MarkerView } from '@/sharing/markerView';
import { DEMO_GOALS, demoSharedGoals } from '@/data/demo/shared';
import { FORMATTED } from '@/lib/queryMeta';

/** Sharing on a goal: who changed it last, and the lock when it stays on this phone. */
interface GoalShare { id?: number; marker?: MarkerView; priv?: boolean }
export interface GoalsModel {
  buffer: ({ label: string; valueText: string; meta: string; pct: number; note: string; edit?: GoalEditRow } & GoalShare) | null;
  afterBuffer: ({ id: number; label: string; sub: string; valueCents: number; edit?: GoalEditRow; /** The goal of a saving plan: it ends with its wish. */ plan?: true } & GoalShare)[];
  /** The other members, when goals are shared with a household: the screen says what is and is not shared. */
  sharedWith?: string[];
  /** False in the shared frame, which has no standing-order card. */
  standingOrder?: boolean;
}

export interface GoalsInput {
  now: Date;
  lang: Lang;
  goals: GoalRow[];
  /** The last day of this period: what a saving plan has put aside by then. Only asked for when a goal has one. */
  periodEnd?: string;
  marks?: Map<number, Marker>;
  others?: string[] | null;
}

export function buildGoals(i: GoalsInput): GoalsModel {
  const buffer = i.goals.find((g) => g.isBuffer);
  const rest = i.goals.filter((g) => !g.isBuffer);
  // It ends with its wish, so there is nothing to edit here, and it is never shared.
  const planned = (g: GoalRow, plan: PlannedSaving) => {
    const valueCents = i.periodEnd ? plannedSavedCents(plan, i.periodEnd) : 0;
    const eur = (cents: number) => formatCents(cents, { lang: i.lang, whole: true });
    return { id: g.id, label: trStored(g.label, i.lang), sub: valueCents < plan.targetCents ? savingUntil(eur(plan.monthlyCents), formatDay(plan.deadline, 'en'), i.lang) : eur(plan.targetCents), valueCents, plan: true as const };
  };
  const pct = buffer && buffer.targetCents > 0 ? Math.round((buffer.savedCents / buffer.targetCents) * 100) : 0;
  const share = (id: number): GoalShare => {
    const m = i.marks?.get(id);
    const v = markerView(m, i.now, i.lang);
    return { id, ...(v ? { marker: v } : {}), ...(m?.private ? { priv: true } : {}) };
  };
  return {
    ...(i.others ? { sharedWith: i.others } : {}),
    buffer: buffer
      ? {
          ...share(buffer.id),
          label: t('buffer-2', i.lang),
          valueText: formatCents(buffer.savedCents, { lang: i.lang, whole: true }),
          pct,
          meta: ofTargetPct(formatCents(buffer.targetCents, { lang: i.lang, whole: true }), pct, i.lang),
          note: perMonthOnTrack(formatCents(buffer.monthlyContributionCents, { lang: i.lang, whole: true }), i.lang),
          edit: { id: buffer.id, label: buffer.label, targetCents: buffer.targetCents, monthlyContributionCents: buffer.monthlyContributionCents, deadline: buffer.deadline, manualBalanceCents: buffer.manualBalanceCents },
        }
      : null,
    // "€ 1.400 · na buffer" (prototype/parts/3-scan-plan.html:166): shown while the goal's own monthly
    // contribution is 0, i.e. it's waiting for the buffer to fill first (fixture.ts's Nieuwe laptop row).
    afterBuffer: rest.map((g) => (g.plan ? planned(g, g.plan) : {
      id: g.id,
      label: trStored(g.label, i.lang),
      sub: g.monthlyContributionCents === 0 ? afterBufferNote(formatCents(g.targetCents, { lang: i.lang, whole: true }), i.lang) : formatCents(g.targetCents, { lang: i.lang, whole: true }),
      valueCents: g.savedCents,
      edit: { id: g.id, label: g.label, targetCents: g.targetCents, monthlyContributionCents: g.monthlyContributionCents, deadline: g.deadline, manualBalanceCents: g.manualBalanceCents },
      ...share(g.id),
    })),
  };
}

export function useGoals() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.goals, demo, state, lang, amsterdamDay(now)], meta: FORMATTED,
    queryFn: async (): Promise<GoalsModel> => {
      if (demo && state === 'shared') return demoSharedGoals(lang);
      if (demo && state === 'empty') return buildGoals({ now, lang, goals: DEMO_GOALS });
      const db = getDb();
      const goals = await listGoals(db);
      const periodEnd = goals.some((g) => g.plan) ? (await currentCycle(db, now, { demo })).cycle.end : undefined;
      const { marks, others } = await shareView(db, 'goal', goals.map((g) => g.id));
      return buildGoals({ now, lang, goals, periodEnd, marks, others });
    },
  });
}
