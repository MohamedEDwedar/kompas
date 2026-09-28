import { t } from '@/i18n';
import { useQuery } from '@tanstack/react-query';
import { weekRange, ofAmount, uncategorised, receiptsToCheck, fixedCostsToConfirm, wishesToDecide, topMerchants, labelOnDay } from '@/i18n/compose';
import { getDb } from '@/data/db';
import { reviewInputFor } from '@/data/repos/review';
import { buildWeeklyReview, weekBounds, type ReviewFigures } from '@/engine/review';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface ReviewKv { label: string; cents: number }
export interface ReviewCleanupItem { label: string; link: string }

export interface ReviewModel {
  rangeLabel: string;
  variable: { spentCents: number; limitCents: number; label: string; amountLabel: string };
  top3Label: string;
  upcoming: ReviewKv[];
  balanceAfter: ReviewKv | null;
  narration: string | null; // Phase 8 writes it; real weeks have none yet
  cleanup: ReviewCleanupItem[];
}

const CLEANUP_LABEL = { tx: uncategorised, receipts: receiptsToCheck, candidates: fixedCostsToConfirm, wishes: wishesToDecide } as const;

/** Phase 6b Task 8: the real week (engine/review.ts figures) in the screen's shape. */
export function formatReview(f: ReviewFigures, week: { weekStart: string; weekEnd: string }, lang: Lang): ReviewModel {
  const whole = (c: number) => formatCents(c, { lang, whole: true });
  return {
    rangeLabel: weekRange(String(Number(week.weekStart.slice(8, 10))), formatDay(week.weekEnd, 'en'), lang),
    variable: { spentCents: f.variableThisWeekCents, limitCents: f.weeklyShareCents, label: t('variable', lang), amountLabel: ofAmount(whole(f.variableThisWeekCents), whole(f.weeklyShareCents), lang) },
    top3Label: f.top3.length ? topMerchants(f.top3.map((r) => ({ name: r.name, amount: whole(r.cents) })), lang) : '',
    upcoming: f.upcoming.map((u) => ({ label: labelOnDay(u.label, formatDay(u.date, 'en'), lang), cents: u.amountCents })),
    balanceAfter: f.balanceAfterCents == null ? null : { label: t('balance-after', lang), cents: f.balanceAfterCents },
    narration: null,
    cleanup: f.cleanup.map((c) => ({ label: CLEANUP_LABEL[c.kind](c.count, lang), link: c.link })),
  };
}

// The demo keeps the prototype's own fixed week, 7–13 Sep 2026 (prototype/parts/4-insights-settings.html
// Screen/WeeklyReview), synchronous so the visual gate sees it on the first frame. Real data (Phase 6b) reads
// this week from the database; undefined while it loads.
export function useReview(): ReviewModel | null | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const real = useQuery({
    queryKey: [qk.review, lang], meta: FORMATTED,
    enabled: !demo,
    queryFn: async () => formatReview(buildWeeklyReview(await reviewInputFor(getDb(), now)), weekBounds(amsterdamDay(now)), lang),
  });
  if (!demo) return real.data;
  return demoReview(lang);
}

function demoReview(lang: Lang): ReviewModel {
  const spentCents = 21800;
  const limitCents = 25300;
  const odidoCents = 2700;
  const balanceAfterCents = 178540;

  return {
    rangeLabel: weekRange('7', formatDay('2026-09-13', 'en'), lang),
    variable: {
      spentCents,
      limitCents,
      label: t('variable', lang),
      amountLabel: ofAmount(formatCents(spentCents, { lang, whole: true }), formatCents(limitCents, { lang, whole: true }), lang),
    },
    top3Label: t('top-3-albert-heijn-eur-67-thuisbezorgd-eur-31-co', lang),
    upcoming: [{ label: t('odido-15-sep', lang), cents: odidoCents }],
    balanceAfter: { label: t('balance-after', lang), cents: balanceAfterCents },
    narration: t('eating-out-eur-96-eur-41-and-one-clothing-purcha', lang),
    cleanup: [
      { label: uncategorised(4, lang), link: '/transactions?review=1' },
      { label: receiptsToCheck(1, lang), link: '/scan/review/1' },
      { label: fixedCostsToConfirm(2, lang), link: '/plan/confirm' },
      { label: wishesToDecide(1, lang), link: '/plan/wishlist' },
    ],
  };
}
