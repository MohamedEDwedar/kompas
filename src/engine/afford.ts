import { monthlyOn } from '@/lib/dateMath';
import type { MoneyAhead } from './due';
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

/** The same amount every payday from `startsOn`, but for the last one: on `readyOn` comes `lastCents`, what is then still missing. */
export interface SavingPlan { perPeriodCents: number; periods: number; lastCents: number; startsOn: string; readyOn: string }

/**
 * The shortest plan of equal amounts in whole euros that takes no more than half of any period it runs through (ruling C-7). `later`: the coming
 * periods in order, up to PLAN_MAX_PERIODS of them. The plan ends within them: about a period it does not know it promises nothing. Null: no such plan.
 */
export function savingPlan(cents: number, later: readonly AffordPeriod[], payday: number): SavingPlan | null {
  if (!(cents > 0)) return null;
  let poorest = Infinity;
  for (let periods = 1; periods <= Math.min(PLAN_MAX_PERIODS, later.length); periods++) {
    poorest = Math.min(poorest, later[periods - 1].leftCents);
    const room = Math.floor((poorest * (1 - KEEP_FRACTION)) / 100) * 100;
    if (!(room > 0)) return null;
    if (periods * room < cents) continue;
    const perPeriodCents = Math.ceil(cents / (periods * 100)) * 100;
    const startsOn = later[0].start;
    const [y, m] = startsOn.split('-').map(Number);
    // From the payday itself, not from startsOn: with payday 31 a period starts on 30 Sep and the next amount comes on 31 Oct.
    return { perPeriodCents, periods, lastCents: cents - (periods - 1) * perPeriodCents, startsOn, readyOn: monthlyOn(y, m + periods - 1, payday) };
  }
  return null;
}

export interface AffordReady {
  ready: true; today: string; day: string; target: AffordPeriod; later: AffordPeriod[]; ahead: AffordPeriod[]; money: MoneyAhead | null;
  beyondDue: readonly { day: string; cents: number; returns: boolean }[]; incomePendingCents: number; payday: number;
  buffer: { balanceCents: number; monthlyFixedCents: number } | null; balanceAsOf: string | null; unknown: string[];
}
export type AffordView = AffordReady | { ready: false; missing: 'income' | 'date' };
export interface AffordRequest { yourCents: number; fullCents: number; savedCents?: number }
export interface AffordResult {
  answer: AffordAnswer; reason: AffordReason; period: { start: string; end: string; isLater: boolean };
  sum: { leftCents: number; thisCents: number; remainingCents: number; days: number; perDayAfterCents: number; usualPerDayCents: number };
  fullCents: number; takenOff: AffordPeriod['takenOff']; short: { day: string; cents: number; beyondDueCents: number } | null; fitsOn: string | null; plan: SavingPlan | null;
  balance: 'known' | 'unknown'; balanceAsOf: string | null; unknown: string[];
}
export const affordAnswer = (_v: AffordReady, _r: AffordRequest): AffordResult | null => { throw new Error('not built yet'); };

export type SplitChoice = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; yourCents: number };
export interface AffordSplit { me: string; members: { id: string; splitIncomeCents: number | null }[] }

/**
 * Your part of a shared thing, for the budget (you pay all of it at the till). The whole amount when there is nobody to share with. You are the
 * payer, so you take an odd cent. `fellBack`: by income was asked, an income is missing, and this is half; the answer must say so (C-3).
 */
export function yourShare(fullCents: number, choice: SplitChoice | null, split: AffordSplit | null): { cents: number; fellBack: boolean } {
  if (!choice || !split || split.members.length < 2 || !split.members.some((m) => m.id === split.me)) return { cents: fullCents, fellBack: false };
  if (choice.mode === 'custom') return { cents: Math.min(fullCents, Math.max(0, Math.round(choice.yourCents))), fellBack: false };
  const incomes = Object.fromEntries(split.members.map((m) => [m.id, m.splitIncomeCents]));
  const { shares, fellBack } = shareOf(fullCents, { mode: choice.mode }, split.members.map((m) => m.id), incomes, split.me);
  return { cents: shares.get(split.me) ?? fullCents, fellBack };
}
