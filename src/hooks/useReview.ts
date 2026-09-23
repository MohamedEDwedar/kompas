import { t } from '@/i18n';
import { weekRange, ofAmount, uncategorised, receiptsToCheck, fixedCostsToConfirm, wishesToDecide } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { useSession } from '@/state/session';

export interface ReviewKv { label: string; cents: number }
export interface ReviewCleanupItem { label: string; link: string }

export interface ReviewModel {
  rangeLabel: string;
  variable: { spentCents: number; limitCents: number; label: string; amountLabel: string };
  top3Label: string;
  upcoming: ReviewKv[];
  balanceAfter: ReviewKv;
  narration: string;
  cleanup: ReviewCleanupItem[];
}

// Weekly review has no backing store yet (Phase 6b computes the real numbers from the closed cycle);
// this is the demo's own fixed week, 7-13 Sep 2026 (prototype/parts/4-insights-settings.html Screen/WeeklyReview),
// same "fixture-derived hook" convention as useChat (src/hooks/useChat.ts). Outside demo there is no
// closed week to review yet, so it returns null (WeeklyReview shows "Nog niets").
export function useReview(): ReviewModel | null {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  if (!demo) return null;

  const spentCents = 21800;
  const limitCents = 25300;
  const odidoCents = 2700;
  const balanceAfterCents = 178540;

  return {
    rangeLabel: weekRange('7', formatDay('2026-09-13', 'nl'), lang),
    variable: {
      spentCents,
      limitCents,
      label: t('variabel', lang),
      amountLabel: ofAmount(formatCents(spentCents, { whole: true }), formatCents(limitCents, { whole: true }), lang),
    },
    top3Label: t('top-3-albert-heijn-eur-67-thuisbezorgd-eur-31-co', lang),
    upcoming: [{ label: t('odido-15-sep', lang), cents: odidoCents }],
    balanceAfter: { label: t('saldo-daarna', lang), cents: balanceAfterCents },
    narration: t('uit-eten-eur-96-eur-41-en-n-kledingaankoop-verkl', lang),
    cleanup: [
      { label: uncategorised(4, lang), link: '/transactions?review=1' },
      { label: receiptsToCheck(1, lang), link: '/scan/review/1' },
      { label: fixedCostsToConfirm(2, lang), link: '/plan/confirm' },
      { label: wishesToDecide(1, lang), link: '/plan/wishlist' },
    ],
  };
}
