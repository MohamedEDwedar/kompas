import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, getLeaks } from '@/data/repos/analytics';
import { getSetting } from '@/data/repos/settings';
import { leaksTotal, rankLeaks, type LeakInput } from '@/engine/leaks';
import { tr, trStored } from '@/i18n';
import { formatCents } from '@/lib/money';
import { cycleFor } from '@/engine/cycle';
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
    // Each demo row's meta line is the prototype's literal text (l.meta — task-5-fix1.md ruling R4: the unit word
    // differs per row and no single composer covers all five), translated whole so it hits its own dictionary
    // entry. A real (non-demo) leak has no such literal (task-5-fix2.md ruling W4) — a generic "N visits · median €"
    // composed from visits/median, through its rule.
    rows: ordered.map((l, idx) => ({
      key: l.key,
      name: trStored(l.name, i.lang),
      meta: l.meta ? tr(l.meta, i.lang) : tr(`${l.visits} visits · median ${formatCents(l.medianCents, { lang: i.lang, whole: true })}`, i.lang),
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
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const leaks = await getLeaks(db, cycle, demo);
      return buildLeaks({ now, lang, leaks, colors: analyticsFor(demo).leaksColors, demo });
    },
  });
}
