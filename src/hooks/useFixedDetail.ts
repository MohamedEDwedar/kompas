import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCommitmentDetails } from '@/data/repos/commitments';
import { getCategorySeries } from '@/data/repos/analytics';
import { demoAnalytics } from '@/data/demo/analytics';
import { t, tr } from '@/i18n';
import { commitmentMonthlyOnDay, expectedOn } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import type { CommitmentDetail } from './useFixed';

export interface FixedDetailModel {
  label: string;
  provider: string;
  meta: string;
  amountCents: number;
  status: { text: string; tone: 'ink-2' | 'tight' | 'fine' };
  categoryLabel: string;
  series: number[];
  seriesCaption: string;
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
  // "Woningstichting · maandelijks, 24e" (prototype/parts/4b-extra-screens.html:191). Huur's own explicit
  // `provider` field wins (its label "Huur" carries no "·" — task-5-fix1.md ruling R4/minors); a
  // commitment without one falls back to splitting a compound label like "Energie · Eneco".
  const provider = c.provider ?? (c.label.includes('·') ? c.label.split('·')[1]!.trim() : c.label);
  return {
    label: c.label,
    provider,
    // Composer arguments are Dutch-source (task-5-fix1.md ruling R3) — monthlyOnDay itself calls tr().
    meta: commitmentMonthlyOnDay(provider, c.dueDay, i.lang),
    amountCents: c.amountCents,
    status: { text: expectedOn(formatDay(iso, 'nl'), i.lang), tone: 'fine' },
    categoryLabel: tr(c.categoryLabel, i.lang),
    series: i.series,
    // "12 maanden · € 1.100 → € 1.150 sinds juli (+ 4,5 %)" is the prototype's own literal caption for
    // this exact series (prototype/parts/4b-extra-screens.html:198); a real caption formula (from/to/%
    // change derived from the series) is Phase 3/8 work.
    seriesCaption: t('12-maanden-eur-1-100-eur-1-150-sinds-juli-4-5', i.lang),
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
      const [commitments, series] = await Promise.all([listCommitmentDetails(db), getCategorySeries(db, 'wonen')]);
      return buildFixedDetail({ now, lang, commitments, series: series.length ? series : demoAnalytics.fixedSeries }, id);
    },
  });
}
