import { monthlyOn } from '@/lib/dateMath';
import { shareOf } from './split';

// Can I afford it? (Clarity C7, spec section 6). Pure, integer cents. This file holds the budget's half of the answer, your share of a shared
// thing and the saving plan; the money check, and the answer made of both halves, come with step 2b.
/** The part of the usual pace that must stay for daily life. */
export const KEEP_FRACTION = 0.5;
/** How many later periods "not yet" looks at. */
export const LATER_PERIODS = 3;
export const PLAN_MAX_PERIODS = 12;

export type AffordAnswer = 'yes' | 'notYet' | 'no';
export type AffordReason = 'fits' | 'tight' | 'below_zero' | 'short' | 'income_not_in' | 'buffer_low';

/** A period as the budget sees it. `days`: those left, today included. `ordinaryPerDayCents`: engine/due.ts, over the whole period. `takenOff`: what Left to spend took off and is still to pay. */
export interface AffordPeriod { start: string; end: string; days: number; leftCents: number; ordinaryPerDayCents: number; takenOff: { label: string; amountCents: number }[] }

/**
 * What the budget alone says. It does not know the money in the account, so a thing that fits here can still leave the owner short at the
 * till: it is half of the answer and never shown as one. Hence no AffordAnswer and no boolean, and its yes carries no reason to show.
 */
export type BudgetHalf = { half: 'budget'; remainingCents: number; perDayAfterCents: number } & ({ budgetFits: true } | { budgetFits: false; because: Extract<AffordReason, 'tight' | 'below_zero'> });

/**
 * The one budget rule (P-1). The thing takes no more than what is left, and either no more than the amount of today, or it leaves at least
 * KEEP_FRACTION of the period's ordinary amount for every day that is left. What costs nothing always fits; nothing else does when nothing is left.
 */
export function budgetHalf(p: AffordPeriod, cents: number): BudgetHalf {
  const days = Math.max(1, p.days);
  const remainingCents = p.leftCents - Math.max(0, cents);
  const sum = { half: 'budget' as const, remainingCents, perDayAfterCents: Math.floor(Math.max(0, remainingCents) / days) };
  // Multiplied by the days, not divided: whole cents, no rounding at the edge.
  const fits = cents <= 0 || (cents <= p.leftCents && (cents * days <= p.leftCents || remainingCents >= KEEP_FRACTION * p.ordinaryPerDayCents * days));
  return fits ? { ...sum, budgetFits: true } : { ...sum, budgetFits: false, because: remainingCents < 0 ? 'below_zero' : 'tight' };
}

/** The same amount every payday from `startsOn`; with the one of `readyOn` the price is reached (the last one may be less). */
export interface SavingPlan { perPeriodCents: number; periods: number; lastCents: number; startsOn: string; readyOn: string }

/**
 * Whole euros a period, never more than half of the poorest of `later`, the coming periods in order. Null when no plan is possible: nothing
 * to spare in one of them, or more than PLAN_MAX_PERIODS. It knows no period after the last of `later`.
 */
export function savingPlan(cents: number, later: readonly AffordPeriod[], payday: number): SavingPlan | null {
  if (!later.length) return null;
  const room = Math.floor((Math.min(...later.map((p) => p.leftCents)) * (1 - KEEP_FRACTION)) / 100) * 100;
  if (!(cents > 0 && room > 0)) return null;
  const periods = Math.ceil(cents / room);
  if (periods > PLAN_MAX_PERIODS) return null;
  const startsOn = later[0].start;
  const [y, m] = startsOn.split('-').map(Number);
  // From the payday itself, not from startsOn: with payday 31 a period starts on 30 Sep and the next amount comes on 31 Oct.
  return { perPeriodCents: Math.ceil(cents / (periods * 100)) * 100, periods, lastCents: 0, startsOn, readyOn: monthlyOn(y, m + periods - 1, payday) };
}

export type SplitChoice = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; yourCents: number };
export interface AffordSplit { me: string; members: { id: string; splitIncomeCents: number | null }[] }

/** Your part of a shared thing, for the budget (you pay all of it at the till). The whole amount when there is nobody to share with. You are the payer, so you take an odd cent. */
export function yourShare(fullCents: number, choice: SplitChoice | null, split: AffordSplit | null): { cents: number; fellBack: boolean } {
  if (!choice || !split || split.members.length < 2 || !split.members.some((m) => m.id === split.me)) return { cents: fullCents, fellBack: false };
  if (choice.mode === 'custom') return { cents: Math.min(fullCents, Math.max(0, Math.round(choice.yourCents))), fellBack: false };
  const incomes = Object.fromEntries(split.members.map((m) => [m.id, m.splitIncomeCents]));
  return { cents: shareOf(fullCents, { mode: choice.mode }, split.members.map((m) => m.id), incomes, split.me).shares.get(split.me) ?? fullCents, fellBack: false };
}
