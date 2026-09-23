import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listGoals, type GoalRow } from '@/data/repos/goals';
import { t } from '@/i18n';
import { ofAmount, perMonthOnTrack } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface GoalsModel {
  buffer: { label: string; ofTarget: string; pct: number; note: string } | null;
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
  return {
    buffer: buffer
      ? {
          label: t('buffer-2', i.lang),
          ofTarget: ofAmount(formatCents(buffer.manualBalanceCents, { whole: true }), formatCents(buffer.targetCents, { whole: true }), i.lang),
          pct: buffer.targetCents > 0 ? Math.round((buffer.manualBalanceCents / buffer.targetCents) * 100) : 0,
          note: perMonthOnTrack(formatCents(buffer.monthlyContributionCents, { whole: true }), i.lang),
        }
      : null,
    // "€ 1.400 · na buffer" style sub-labels need the goal's own full target text; the demo's Nieuwe
    // laptop row contributes 0/month until the buffer is full (fixture.ts comment).
    afterBuffer: rest.map((g) => ({ id: g.id, label: g.label, sub: formatCents(g.targetCents, { whole: true }), valueCents: g.manualBalanceCents })),
  };
}

export function useGoals() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['goals', demo, state, lang],
    queryFn: async (): Promise<GoalsModel> => {
      const goals = await listGoals(getDb());
      return buildGoals({ now, lang, goals });
    },
  });
}
