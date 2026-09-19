// phone spec §11.5 / prototype/parts/7-js.html runCheck(): rule order is over -> tight -> fine
// (DECISIONS ruling L). All amounts in cents; ratios (days, category) are unit-agnostic so no
// euro conversion is needed anywhere here.
export interface PurchaseCheckInput {
  amountCents: number;
  safeCents: number;
  perDayCents: number;
  left: number;
  category?: { spentCents: number; limitCents: number; label: string };
}
export interface PurchaseCheckResult {
  word: 'fits' | 'tight' | 'notNow';
  daysOfAllowance: number;
  categoryAfterCents?: number;
  perDayAfterCents: number;
}

export function purchaseCheck(i: PurchaseCheckInput): PurchaseCheckResult {
  const daysOfAllowance = i.perDayCents > 0 ? i.amountCents / i.perDayCents : 0;
  const safeAfterCents = i.safeCents - i.amountCents;
  const perDayAfterCents = i.left > 0 ? Math.max(0, safeAfterCents) / i.left : Math.max(0, safeAfterCents);
  const categoryAfterCents = i.category ? i.category.spentCents + i.amountCents : undefined;
  const categoryOver = i.category ? categoryAfterCents! > i.category.limitCents : false;

  const word: PurchaseCheckResult['word'] =
    safeAfterCents < 0 ? 'notNow' : categoryOver || perDayAfterCents < 0.5 * i.perDayCents ? 'tight' : 'fits';

  return { word, daysOfAllowance, categoryAfterCents, perDayAfterCents };
}
