import { addDays, daysBetween, monthlyOn } from '@/lib/dateMath';
import { leftAfterOn, perDayOn, type MoneyAhead } from './due';
import { shareOf } from './split';
import type { CycleInputs } from './budget';
import type { Cycle } from './cycle';
import type { LiabilityFacts } from './outstanding';

// Can I afford it? (Clarity C7, spec section 6). Pure, integer cents. Yes needs both halves: the budget (what is left to spend) and the money (what
// is on the accounts, as Plan → Due counts it). A wrong yes is the worst answer there is, so in doubt it is not yes.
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

/** What the answer is worked out from (affordView). `day`: the day of buying, never before today. */
export interface AffordReady {
  ready: true; today: string; day: string;
  target: AffordPeriod; // the period that holds `day`
  later: AffordPeriod[]; // the LATER_PERIODS after `target`: what "not yet" looks at
  ahead: AffordPeriod[]; // the PLAN_MAX_PERIODS after today's: a saving plan starts on the next payday, whatever day was asked
  money: MoneyAhead | null; // Due's own; null when no balance is known
  /** Money Due counts on that will not be on the account on that day. `returns`: it comes back by a settle-up, so it counts within its own period only. */
  beyondDue: readonly { day: string; cents: number; returns: boolean }[];
  incomePendingCents: number; // this period's main income while it is not in; else 0
  payday: number; buffer: { balanceCents: number; monthlyFixedCents: number } | null;
  balanceAsOf: string | null; // the day of the oldest balance that counts; null: not known
  unknown: string[]; // what falls due up to the end of `target` with an amount nobody knows
}
/** Without a payday or an income there is no answer (P-17), nor for a day further than a year (P-7). */
export type AffordView = AffordReady | { ready: false; missing: 'income' | 'date' };

/** `savedCents`: put aside for this thing by its saving plan. It comes off the budget, never off the till. */
export interface AffordRequest { yourCents: number; fullCents: number; savedCents?: number }
export interface AffordResult {
  answer: AffordAnswer; reason: AffordReason; period: { start: string; end: string; isLater: boolean };
  sum: { leftCents: number; thisCents: number; remainingCents: number; days: number; perDayAfterCents: number; usualPerDayCents: number };
  fullCents: number; takenOff: AffordPeriod['takenOff'];
  /** The first day the accounts would go below zero, also when the budget is the reason. `beyondDueCents`: how much of it Due does not show. */
  short: { day: string; cents: number; beyondDueCents: number } | null;
  fitsOn: string | null; plan: SavingPlan | null; balance: 'known' | 'unknown'; balanceAsOf: string | null; unknown: string[];
}

export interface AffordFacts {
  today: string; payday: number | null; cycle: Cycle; salaryDates: string[]; inputs: CycleInputs; liabilities: LiabilityFacts[]; debitDays: ReadonlyMap<number, readonly string[]>;
  openCents: number; received?: { incomeId: number; until: string }; buffer: { balanceCents: number } | null; balanceAsOf: string | null; split: AffordSplit | null;
  atBank: readonly { commitmentId: number; cents: number }[]; credits: readonly { incomeId: number; day: string }[];
}
export const affordView = (_f: AffordFacts, _on: string | null): AffordView => { throw new Error('not built yet'); };

/** An amount that a period pays from its own amount per day. */
interface Spend { period: AffordPeriod; cents: number }
/** What such a period then has per day, rounded as Left to spend is. */
const perDayAfter = (s: Spend) => Math.round(Math.max(0, s.period.leftCents - s.cents) / Math.max(1, s.period.days));

// Due's figure of a day, kept with the money it was read from: every amount that is typed asks for the same days again.
const dueDays = new WeakMap<MoneyAhead, Map<string, number>>();
function dueOn(m: MoneyAhead, day: string): number {
  let days = dueDays.get(m);
  if (!days) dueDays.set(m, (days = new Map()));
  let cents = days.get(day);
  if (cents === undefined) days.set(day, (cents = leftAfterOn(m, day)!));
  return cents;
}

/**
 * The money check: the first day from `day` to the end of the last period of `spends` on which the accounts go below zero with `fullCents` paid on
 * `day`, or null. It is Due with the thing as one more payment. A period that pays for it has less per day, or its cost would come off twice.
 * `extraCents`: money that is not in yet, to see whether that alone is what is missing.
 */
function shortOn(v: AffordReady, m: MoneyAhead, day: string, fullCents: number, spends: readonly Spend[], extraCents = 0): AffordResult['short'] {
  const last = spends[spends.length - 1], p = last.period;
  const from = (q: AffordPeriod) => (q.start > m.today ? q.start : m.today);
  const freed = (s: Spend, d: string) => {
    const to = d > s.period.end ? addDays(s.period.end, 1) : d;
    return to > from(s.period) ? (perDayOn(m, from(s.period)) - perDayAfter(s)) * daysBetween(from(s.period), to) : 0;
  };
  const beyond = (d: string) => v.beyondDue.reduce((sum, x) => (x.day <= d && (!x.returns || x.day >= p.start) ? sum + x.cents : sum), 0);
  const left = (d: string) => dueOn(m, d) + extraCents - beyond(d) - fullCents + spends.reduce((sum, s) => sum + freed(s, d), 0);
  for (let d = day; d <= p.end; d = addDays(d, 1)) if (left(d) < 0) return { day: d, cents: -left(d), beyondDueCents: beyond(d) };
  // Due does not take the amount of the day itself. On the last evening it is gone too, and the next income is not in: all that the period had left, to the cent.
  const evening = left(p.end) + perDayAfter(last) * daysBetween(from(p), p.end) - Math.max(0, p.leftCents - last.cents);
  return evening < 0 ? { day: p.end, cents: -evening, beyondDueCents: beyond(p.end) } : null;
}

/** The answer (amendments 0.1). Null when there is none to give: no amount, or amounts that make no sense. */
export function affordAnswer(v: AffordReady, r: AffordRequest): AffordResult | null {
  const { yourCents, fullCents, savedCents = 0 } = r;
  if (![yourCents, fullCents, savedCents].every(Number.isSafeInteger) || yourCents <= 0 || fullCents < yourCents || savedCents < 0) return null;
  const cents = Math.max(0, yourCents - savedCents);
  const m = v.money, half = budgetHalf(v.target, cents);
  const budgetFits = (p: AffordPeriod) => budgetHalf(p, cents).budgetFits;
  const shortage = (p: AffordPeriod, day: string, extraCents = 0) => (m ? shortOn(v, m, day, fullCents, [{ period: p, cents }], extraCents) : null);
  // The income that is not in is all that is missing. Without a balance nothing says that this period can do without it.
  const waits = (p: AffordPeriod, day: string) => v.incomePendingCents > 0 && budgetFits(p) && (m ? !!shortage(p, day) && !shortage(p, day, v.incomePendingCents) : p.start <= v.today);

  const short = shortage(v.target, v.day);
  const result = (answer: AffordAnswer, reason: AffordReason, o: { fitsOn?: string; plan?: SavingPlan | null } = {}): AffordResult => ({
    answer, reason, period: { start: v.target.start, end: v.target.end, isLater: v.target.start > v.today },
    sum: { leftCents: v.target.leftCents, thisCents: cents, remainingCents: half.remainingCents, days: v.target.days, perDayAfterCents: half.perDayAfterCents, usualPerDayCents: v.target.ordinaryPerDayCents },
    fullCents, takenOff: v.target.takenOff, short, fitsOn: o.fitsOn ?? null, plan: o.plan ?? null, balance: m ? 'known' : 'unknown', balanceAsOf: v.balanceAsOf, unknown: v.unknown,
  });

  if (waits(v.target, v.day)) return result('notYet', 'income_not_in');
  if (half.budgetFits && !short) return result('yes', 'fits');
  const reason = half.budgetFits ? 'short' : half.because;
  const next = v.later.find((p) => budgetFits(p) && !shortage(p, p.start));
  if (next) return result('notYet', reason, { fitsOn: next.start });
  if (v.later.some((p) => waits(p, p.start))) return result('notYet', 'income_not_in'); // a later period would do, but no date is promised on money that is not in

  // No. The Buffer is only named when covering what is missing would bring it below a month of fixed costs, and it holds one now.
  const missing = Math.max(0, -half.remainingCents, short?.cents ?? 0), b = v.buffer;
  const breaksBuffer = !!b && b.monthlyFixedCents > 0 && b.balanceCents >= b.monthlyFixedCents && b.balanceCents - missing < b.monthlyFixedCents;
  // A plan is offered when the accounts can also pay all of it on its last day.
  const plan = savingPlan(cents, v.ahead, v.payday);
  const pays = plan && (!m || !shortOn(v, m, plan.readyOn, fullCents, v.ahead.slice(0, plan.periods).map((period, k) => ({ period, cents: k === plan.periods - 1 ? plan.lastCents : plan.perPeriodCents }))));
  return result('no', breaksBuffer ? 'buffer_low' : reason, { plan: pays ? plan : null });
}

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
