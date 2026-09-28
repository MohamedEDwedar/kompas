import { purchaseCheck, type PurchaseCheckResult } from '@/engine/purchaseCheck';
import { categoryAfter, daysOfAllowance, thenBelowZero, thenPerDay } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import type { Lang } from '@/state/session';
import type { TodayModel } from './useToday';

// Phase 6b: the Check sheet's verdict (§11.5), shared with WishDecide's fresh check of a parked wish. Reads the
// cycle figures Today already computed; a budgeted category adds its "… staat dan op" line.
export function checkVerdict(today: Pick<TodayModel, 'cycle' | 'explain' | 'categories'> | undefined, amountCents: number | null, categoryKey: string | null | undefined, lang: Lang): { word: PurchaseCheckResult['word']; lines: string[] } | null {
  if (!today?.cycle || !today.explain || amountCents == null) return null;
  const category = today.categories.find((c) => c.categoryKey === categoryKey);
  const result = purchaseCheck({
    amountCents,
    safeCents: today.explain.freeCents,
    perDayCents: today.explain.perDayCents,
    left: today.cycle.left,
    category: category ? { spentCents: category.spentCents, limitCents: category.limitCents, label: category.label } : undefined,
  });
  const lines = [daysOfAllowance(result.daysOfAllowance, lang)];
  if (category && result.categoryAfterCents != null) {
    lines.push(categoryAfter(category.label, formatCents(result.categoryAfterCents, { lang, whole: true }), formatCents(category.limitCents, { lang, whole: true }), lang));
  }
  lines.push(
    result.word === 'notNow'
      ? thenBelowZero(formatCents(amountCents - today.explain.freeCents, { lang, whole: true }), lang)
      : thenPerDay(formatCents(Math.round(result.perDayAfterCents), { lang, whole: true }), lang),
  );
  return { word: result.word, lines };
}
