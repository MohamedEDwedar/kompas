import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getCommitmentPaidThisCycle, listCommitmentDetails } from '@/data/repos/commitments';
import { getCategorySeries } from '@/data/repos/analytics';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { FIXED_DETAIL_CONTRACT, FIXED_DETAIL_HISTORY } from '@/data/demo/fixedDetail';
import { t, tr } from '@/i18n';
import { commitmentMonthlyOnDay, expectedOn, paidOn } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import type { CommitmentDetail } from './useFixed';

export interface FixedDetailHistoryRow {
  date: string;
  amountCents: number;
}

export interface FixedDetailContract {
  label: string;
  sub: string;
}

export interface FixedDetailModel {
  label: string;
  provider: string;
  meta: string;
  amountCents: number;
  status: { text: string; tone: 'fine' };
  categoryKey: string;
  categoryLabel: string;
  series: number[];
  seriesCaption: string;
  history: FixedDetailHistoryRow[];
  contract: FixedDetailContract | null;
}

export interface FixedDetailInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  commitments: CommitmentDetail[];
  series: number[];
  // The real "did this land in the current cycle" check (task-5-fix2.md fix #6) — computed by the hook
  // via getCommitmentPaidThisCycle, real for demo and non-demo alike.
  paidThisCycle: { iso: string; cents: number } | null;
}

export function buildFixedDetail(i: FixedDetailInput, id: number): FixedDetailModel | null {
  const c = i.commitments.find((x) => x.id === id);
  if (!c) return null;
  const expectedIso = `${i.now.getFullYear()}-${String(i.now.getMonth() + 1).padStart(2, '0')}-${String(c.dueDay).padStart(2, '0')}`;
  // "Woningstichting · maandelijks, 24e" (prototype/parts/4b-extra-screens.html:191). Huur's own explicit
  // `provider` field wins (its label "Huur" carries no "·" — task-5-fix1.md ruling R4/minors); a
  // commitment without one falls back to splitting a compound label like "Energie · Eneco".
  const provider = c.provider ?? (c.label.includes('·') ? c.label.split('·')[1]!.trim() : c.label);
  // Composer arguments are Dutch-source (task-5-fix1.md ruling R3) — both composers call tr() themselves.
  // The prototype only ever shows the "verwacht" chip statically, styled `chip fine`
  // (4b-extra-screens.html:194) — there's no second state to reverse-engineer a distinct style from, so
  // "betaald" reuses the same `fine` tone rather than inventing a new one (task-5-fix3.md item 5).
  const status = i.paidThisCycle
    ? { text: paidOn(formatDay(i.paidThisCycle.iso, 'nl'), i.lang), tone: 'fine' as const }
    : { text: expectedOn(formatDay(expectedIso, 'nl'), i.lang), tone: 'fine' as const };
  const history = i.demo ? FIXED_DETAIL_HISTORY[c.id] ?? [] : []; // ponytail: no real per-commitment history query yet outside demo
  const contract = i.demo ? FIXED_DETAIL_CONTRACT[c.id] : undefined; // ponytail: no real commitment→contract link for Huur outside demo
  return {
    label: tr(c.label, i.lang),
    provider,
    meta: commitmentMonthlyOnDay(provider, c.dueDay, i.lang),
    amountCents: c.amountCents,
    status,
    categoryKey: c.categoryKey,
    categoryLabel: tr(c.categoryLabel, i.lang),
    series: i.series,
    // "12 maanden · € 1.100 → € 1.150 sinds juli (+ 4,5 %)" is the prototype's own literal caption for
    // this exact series (prototype/parts/4b-extra-screens.html:198); a real caption formula (from/to/%
    // change derived from the series) is Phase 3/8 work.
    seriesCaption: i.demo ? t('12-maanden-eur-1-100-eur-1-150-sinds-juli-4-5', i.lang) : '', // ponytail: no real caption formula yet
    history: history.map((h) => ({ date: formatDay(h.iso, i.lang), amountCents: h.amountCents })),
    contract: contract ? { label: t(contract.labelId, i.lang), sub: t(contract.subId, i.lang) } : null,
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
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const [commitments, paidThisCycle] = await Promise.all([
        listCommitmentDetails(db),
        getCommitmentPaidThisCycle(db, id, cycle.start, cycle.end),
      ]);
      // The spark series is the commitment's own category (not always 'wonen' — task-5-fix2.md ruling
      // W4), so it's fetched after the commitment lookup, not in the same Promise.all.
      const categoryKey = commitments.find((c) => c.id === id)?.categoryKey ?? 'wonen';
      const series = await getCategorySeries(db, categoryKey, demo);
      // ponytail: demoAnalytics.fixedSeries is demo-only reference data — outside demo an empty real
      // series (getCategorySeries has no real rows yet either, this phase) stays empty rather than
      // silently substituting the demo's own numbers (task-5-fix3.md item 4).
      const filledSeries = series.length ? series : demo ? demoAnalytics.fixedSeries : [];
      return buildFixedDetail({ now, lang, demo, commitments, series: filledSeries, paidThisCycle }, id);
    },
  });
}
