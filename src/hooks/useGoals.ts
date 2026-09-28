import { useQuery } from '@tanstack/react-query';
import type { GoalEditRow } from '@/components/sheets/GoalEdit';
import { getDb } from '@/data/db';
import { listGoals, type GoalRow } from '@/data/repos/goals';
import { t, trStored } from '@/i18n';
import { afterBufferNote, ofTargetPct, perMonthOnTrack } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface GoalsModel {
  buffer: { label: string; valueText: string; meta: string; pct: number; note: string; edit?: GoalEditRow } | null;
  afterBuffer: { id: number; label: string; sub: string; valueCents: number }[];
}

export interface GoalsInput {
  now: Date;
  lang: Lang;
  goals: GoalRow[];
}

export function buildGoals(i: GoalsInput): GoalsModel {
  const buffer = i.goals.find((g) => g.isBuffer);
  const rest = i.goals.filter((g) => !g.isBuffer);
  const pct = buffer && buffer.targetCents > 0 ? Math.round((buffer.savedCents / buffer.targetCents) * 100) : 0;
  return {
    buffer: buffer
      ? {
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
    afterBuffer: rest.map((g) => ({
      id: g.id,
      label: trStored(g.label, i.lang),
      sub: g.monthlyContributionCents === 0 ? afterBufferNote(formatCents(g.targetCents, { lang: i.lang, whole: true }), i.lang) : formatCents(g.targetCents, { lang: i.lang, whole: true }),
      valueCents: g.savedCents,
    })),
  };
}

export function useGoals() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.goals, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<GoalsModel> => {
      const goals = await listGoals(getDb());
      return buildGoals({ now, lang, goals });
    },
  });
}
