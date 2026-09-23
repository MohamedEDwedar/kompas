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
  // AmountInput never produces a negative value (it's a price, not a refund) — a negative amountCents
  // can only reach here from a caller bug, so it's clamped to 0 (a free "purchase" always fits) rather
  // than let it silently subtract from safe-to-spend / a category's spend.
  const amountCents = Math.max(0, i.amountCents);
  const daysOfAllowance = i.perDayCents > 0 ? amountCents / i.perDayCents : 0;
  const safeAfterCents = i.safeCents - amountCents;
  const perDayAfterCents = i.left > 0 ? Math.max(0, safeAfterCents) / i.left : Math.max(0, safeAfterCents);
  const categoryAfterCents = i.category ? i.category.spentCents + amountCents : undefined;
  // A category limit of 0 cents (no budget set) can't be divided into a ratio, so this compares the
  // cents directly rather than (spent+amount)/limit > 1 — any spend at all is immediately "over".
  const categoryOver = i.category ? categoryAfterCents! > i.category.limitCents : false;

  const word: PurchaseCheckResult['word'] =
    safeAfterCents < 0 ? 'notNow' : categoryOver || perDayAfterCents < 0.5 * i.perDayCents ? 'tight' : 'fits';

  return { word, daysOfAllowance, categoryAfterCents, perDayAfterCents };
}
