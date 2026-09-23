import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getLeaks } from '@/data/repos/analytics';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { leaksTotal, rankLeaks, type LeakInput } from '@/engine/leaks';
import { tr } from '@/i18n';
import { formatCents } from '@/lib/money';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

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

// One prototype row ("Snacks & drank op bonnen") reads "N bonnen · X % van boodschappen" instead of the
// other four's "N bezoeken · mediaan € X" — not reproduced here (LeakInput has no "is a receipt-kind
// rollup, not a merchant" flag yet); a screen-level override until the engine models that distinction.
function leakMeta(l: LeakInput, lang: Lang): string {
  return tr(`${l.visits} bezoeken · mediaan ${formatCents(l.medianCents, { whole: true })}`, lang);
}

// ponytail: rank by total; Phase 3 adds the "small, frequent" filter. The prototype's own leaks list is
// in its own hand-authored order (Coffee Company first) — only rank when NOT demo, so the demo screen
// keeps matching the reference image (task-4-brief.md's note on rankLeaks/leaksTotal).
export function buildLeaks(i: LeaksInput): LeaksModel {
  const ordered = i.demo ? i.leaks : rankLeaks(i.leaks);
  return {
    totalCents: leaksTotal(i.leaks),
    rows: ordered.map((l, idx) => ({ key: l.key, name: tr(l.name, i.lang), meta: leakMeta(l, i.lang), totalCents: l.totalCents, series: l.series, colorKey: i.colors[idx % i.colors.length] })),
  };
}

export function useLeaks() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['leaks', demo, state, lang],
    queryFn: async (): Promise<LeaksModel> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const leaks = await getLeaks(db, cycle);
      return buildLeaks({ now, lang, leaks, colors: demoAnalytics.leaksColors, demo });
    },
  });
}
