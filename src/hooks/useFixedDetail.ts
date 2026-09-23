import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCommitments } from '@/data/repos/commitments';
import { getCategorySeries } from '@/data/repos/analytics';
import { demoAnalytics } from '@/data/demo/analytics';
import { t, tr } from '@/i18n';
import { expectedOn } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import type { CommitmentDetail } from './useFixed';

export interface FixedDetailModel {
  label: string;
  meta: string;
  amountCents: number;
  status: { text: string; tone: 'ink-2' | 'tight' | 'fine' };
  categoryLabel: string;
  series: number[];
}

export interface FixedDetailInput {
  now: Date;
  lang: Lang;
  commitments: CommitmentDetail[];
  series: number[];
}

export function buildFixedDetail(i: FixedDetailInput, id: number): FixedDetailModel | null {
  const c = i.commitments.find((x) => x.id === id);
  if (!c) return null;
  const iso = `${i.now.getFullYear()}-${String(i.now.getMonth() + 1).padStart(2, '0')}-${String(c.dueDay).padStart(2, '0')}`;
  return {
    label: c.label,
    meta: tr(c.categoryLabel, i.lang) + ' · ' + t(c.cadence === 'monthly' ? 'maandelijks' : c.cadence === 'quarterly' ? 'per-kwartaal-2' : 'jaarlijks', i.lang),
    amountCents: c.amountCents,
    status: { text: expectedOn(formatDay(iso, i.lang), i.lang), tone: 'fine' },
    categoryLabel: tr(c.categoryLabel, i.lang),
    series: i.series,
  };
}

export function useFixedDetail(id: number) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['fixedDetail', demo, state, lang, id],
    queryFn: async (): Promise<FixedDetailModel | null> => {
      const db = getDb();
      const [rows, series] = await Promise.all([listCommitments(db), getCategorySeries(db, 'wonen')]);
      const commitments: CommitmentDetail[] = rows.map((c) => ({
        id: c.id,
        label: c.label,
        amountCents: c.amountCents,
        cadence: 'monthly',
        dueDay: c.dueDay,
        categoryKey: c.categoryKey,
        categoryLabel: c.categoryKey,
        confirmed: true,
        detectedSeen: null,
      }));
      return buildFixedDetail({ now, lang, commitments, series: series.length ? series : demoAnalytics.fixedSeries }, id);
    },
  });
}
