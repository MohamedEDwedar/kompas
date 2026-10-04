import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, getLeaks } from '@/data/repos/analytics';
import { currentCycle } from '@/data/repos/engineInputs';
import { leaksTotal, rankLeaks, type LeakInput } from '@/engine/leaks';
import { trStored } from '@/i18n';
import { leakKindsMeta, leakMeta } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface LeaksModel {
  totalCents: number;
  rows: { key: string; name: string; meta: string; totalCents: number; series: number[]; colorKey: string }[];
}

export interface LeaksInput {
  now: Date;
  lang: Lang;
  leaks: LeakInput[];
  colors: string[];
  demo: boolean;
}

// ponytail: rank by total (the engine applies the "small, frequent" filter). The prototype's own leaks list is
// in its own hand-authored order (Coffee Company first) — only rank when NOT demo, so the demo screen
// keeps matching the reference image (task-4-brief.md's note on rankLeaks/leaksTotal).
export function buildLeaks(i: LeaksInput): LeaksModel {
  const ordered = i.demo ? i.leaks : rankLeaks(i.leaks);
  return {
    totalCents: leaksTotal(i.leaks),
    // Why each row is a leak: a shop reads "<shop> · n visits · usually € x", the receipt kinds "Snacks and drinks from n receipts".
    rows: ordered.map((l, idx) => ({
      key: l.key,
      name: trStored(l.name, i.lang),
      meta: l.kind === 'receipt-kinds' ? leakKindsMeta(l.visits, i.lang) : leakMeta(trStored(l.name, i.lang), l.visits, l.medianCents, i.lang),
      totalCents: l.totalCents,
      series: l.series,
      colorKey: i.colors[idx % i.colors.length],
    })),
  };
}

export function useLeaks() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.leaks, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<LeaksModel> => {
      const db = getDb();
      const { cycle, salaryDates } = await currentCycle(db, now, { demo });
      const leaks = await getLeaks(db, cycle, demo, salaryDates);
      return buildLeaks({ now, lang, leaks, colors: analyticsFor(demo).leaksColors, demo });
    },
  });
}
