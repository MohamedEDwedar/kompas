import { addDays, daysBetween } from '@/lib/dateMath';
import type { AgendaPayment, PaymentSource } from './agenda';
import { cycleQuantities, incomeBetween, type CycleInputs, type CycleQuantities, type IncomeRow } from './budget';
import type { Cycle } from './cycle';
import { instalmentsDue, owedOn, type LiabilityFacts } from './outstanding';
import { movedForPlansCents, plannedIn, plannedInCents, stillHerePerPlan, type RunningPlan } from './savings';

// Plan → Due (spec section 5): every coming payment in date order, certain or likely, with what is left after each. It dates
// nothing itself: it takes the Agenda's own payments (agendaPayments.ts), so the two always agree. Pure.
export const DUE_DAYS = 60;
export interface DueItem extends AgendaPayment { certain: boolean; leftAfterCents: number | null; short: boolean }

/** The ordinary amount per day of a period: what it has for variable spending, spent or not, over its days. */
export const ordinaryPerDayCents = (q: { safeCents: number; variableSpentCents: number }, days: number): number => Math.round(Math.max(0, q.safeCents + q.variableSpentCents) / days);

/** An income booked this many days before its day is that day's: before Christmas a salary comes about a week early. An income of the month before is further away. */
export const EARLY_DAYS = 10;
/** An income that is in the balance already: its paydays up to and including `until` bring nothing more. */
export interface Received { incomeId: number; until: string }

/**
 * The money that is put aside. `plans`: the saving plans (C7), also those that ended: each takes its part off its own periods. Moved to savings: in this period
 * (`savedCents`), and since `movedSince`, less what came back (`movedCents`). That is the day on which the first plan that runs began, or one that ran beside it:
 * what came back for that one was moved for it as well (C-73). Null: no plan runs. What was moved to an account that counts is not gone, so it is in neither (C-68).
 */
export interface SavingFacts { plans: readonly (RunningPlan & { running: boolean })[]; savedCents: number; movedCents: number; movedSince: string | null }
/** What the other goals ask of a period, the same in every one. */
const goalsCents = (f: { inputs: CycleInputs } & Pick<SavingFacts, 'plans'>): number => f.inputs.savingsTargetCents - plannedIn(f.plans, f.inputs.cycle);

/**
 * A period after this one as the budget sees it: the same incomes and goals, its own part of a saving plan, fixed costs, instalments, contracts and yearly amounts;
 * nothing spent or paid yet. So it goes at its own pace, not at this one's (C7, C-17). `commitments`: those of that period, when a share starts or stops in between.
 */
export const laterQuantities = (f: { today: string; inputs: CycleInputs; facts: LiabilityFacts[] } & Pick<SavingFacts, 'plans'>, cycle: Cycle, commitments = f.inputs.commitments): CycleQuantities => cycleQuantities({
  ...f.inputs, cycle, commitments, savingsTargetCents: goalsCents(f) + plannedIn(f.plans, cycle), paidCommitmentIds: [], debitDays: undefined, receivedIncomeCents: 0, variableSpentCents: 0, cashCents: 0, pendingWishesCents: 0,
  instalments: instalmentsDue(owedOn(f.facts, f.today, cycle.start), cycle),
});

/** An amount that is not there to spend from `day` on: what Kompas asks to move to savings, on the day it asks, or what a saving plan (`planId`, `name`) puts aside. */
export interface SavingAsked { day: string; cents: number; planId?: number; name?: string }
/** What is still to be moved of this period's savings, from today on, and the whole amount again on every later payday (`paydays`). What is moved more than was asked is no advance on the next. */
export const savingsAsked = (i: { today: string; targetCents: number; movedCents: number; paydays: readonly string[] }): SavingAsked[] =>
  [{ day: i.today, cents: Math.max(0, i.targetCents - i.movedCents) }, ...i.paydays.map((day) => ({ day, cents: i.targetCents }))].filter((x) => x.cents > 0);

/**
 * What the saving plans that run have put aside by the end of this period and is still on the accounts, and their part of every later one. It stays there until the
 * thing is bought, and it is not there for something else. What was moved to savings has gone from the balance already.
 */
export function plansAside(f: { today: string; cycle: Cycle; inputs: CycleInputs } & SavingFacts, later: readonly { start: string; end: string }[]): SavingAsked[] {
  const running = f.plans.filter((p) => p.running), here = stillHerePerPlan(running, movedForPlans(f), f.cycle.end);
  return running.flatMap((p, k) => [{ day: f.today, cents: here[k] }, ...later.map((c) => ({ day: c.start, cents: plannedInCents(p, c) }))].map((x) => ({ ...x, planId: p.id, name: p.label }))).filter((x) => x.cents > 0);
}
/** Of what was moved to savings: the part of the plans that run. */
export const movedForPlans = (f: { cycle: Cycle; inputs: CycleInputs } & SavingFacts): number =>
  movedForPlansCents(f.movedSince == null ? [] : [{ startsOn: f.movedSince }], { sinceCents: f.movedCents, periodCents: f.savedCents, goalsCents: goalsCents(f) }, f.cycle.end);

/**
 * The money of the coming days as Plan → Due counts it, the one base of Due and of "Can I afford it?". `allowance`: the amount per day for
 * daily life up to and including `until`, ascending; the last one also holds after its day.
 */
export interface MoneyAhead {
  today: string; payments: readonly AgendaPayment[]; incomes: readonly IncomeRow[]; balanceNowCents: number | null; openCents: number;
  received: readonly Received[]; savings: readonly SavingAsked[]; allowance: readonly { until: string; perDayCents: number }[];
}
export interface DueInput {
  payments: readonly AgendaPayment[]; today: string; incomes: readonly IncomeRow[]; balanceNowCents: number | null; perDayCents: number;
  received?: readonly Received[]; savings?: readonly SavingAsked[]; openCents?: number; periodEnd?: string; later?: readonly { until: string; perDayCents: number }[];
}

/** The same money with its amounts per day in a row: `perDayCents` up to and including `periodEnd`, then those of the periods after it (`later`). */
export const moneyAhead = (i: DueInput): MoneyAhead => ({
  today: i.today, payments: i.payments, incomes: i.incomes, balanceNowCents: i.balanceNowCents, openCents: i.openCents ?? 0, received: i.received ?? [], savings: i.savings ?? [],
  allowance: [{ until: i.periodEnd ?? i.today, perDayCents: i.perDayCents }, ...(i.later ?? [])],
});

/**
 * What Due and "Can I afford it?" count with, from the inputs of this period. `payments`: up to any day. `later`: the periods after this one, in order, as far as
 * the payments go; on the first day of each Kompas asks for the savings again (C6, M-3), and a saving plan puts its part aside (C7).
 */
export const dueInput = (f: { today: string; cycle: Cycle; inputs: CycleInputs; openCents: number; received: readonly Received[] } & SavingFacts, payments: readonly AgendaPayment[], perDayCents: number, later: readonly { start: string; end: string; perDayCents: number }[]): DueInput => ({
  payments, today: f.today, incomes: f.inputs.incomes, balanceNowCents: f.inputs.balanceNowCents, perDayCents, openCents: f.openCents, received: f.received, periodEnd: f.cycle.end,
  later: later.map((p) => ({ until: p.end, perDayCents: p.perDayCents })),
  savings: [...savingsAsked({ today: f.today, targetCents: goalsCents(f), movedCents: f.savedCents, paydays: later.map((p) => p.start) }), ...plansAside(f, later)],
});

/** The amount per day that `day` takes. */
export const perDayOn = (m: MoneyAhead, day: string): number => (m.allowance.find((a) => a.until >= day) ?? m.allowance[m.allowance.length - 1]).perDayCents;

// The amounts per day from today up to the day before `day`: the day itself is still to be spent.
function spentBefore(m: MoneyAhead, day: string): number {
  let from = m.today, total = 0;
  m.allowance.forEach((a, i) => {
    const to = i === m.allowance.length - 1 || a.until >= day ? day : addDays(a.until, 1);
    if (to > from) { total += a.perDayCents * daysBetween(from, to); from = to; }
  });
  return total;
}

// What is left on `day` when `paidCents` of payments have gone by then: the one formula. Today's income is in the balance already.
function leftWith(m: MoneyAhead, day: string, paidCents: number): number | null {
  if (m.balanceNowCents == null) return null;
  const tomorrow = addDays(m.today, 1);
  const income = m.incomes.reduce((sum, i) => {
    const until = m.received.find((r) => r.incomeId === i.id)?.until;
    return sum + incomeBetween([i], until && until >= tomorrow ? addDays(until, 1) : tomorrow, day);
  }, 0);
  const saved = m.savings.reduce((sum, s) => (s.day <= day ? sum + s.cents : sum), 0);
  return m.balanceNowCents + income - m.openCents - paidCents - saved - spentBefore(m, day);
}

/** What is left on `day`, every payment up to and including that day paid: Due's "Left after". Null without a balance. */
export const leftAfterOn = (m: MoneyAhead, day: string): number | null =>
  leftWith(m, day, m.payments.reduce((sum, p) => (p.target.type !== 'calendar' && p.day >= m.today && p.day <= day ? sum + (p.amountCents ?? 0) : sum), 0));

// Within a day. A calendar reminder carries no money and is not listed.
const ORDER: Record<PaymentSource, number> = { fixed_cost: 0, outstanding: 1, contract_notice: 2, yearly_cost: 3 };

/**
 * `payments` from today to `days` on. Left after = the balance, plus the income from tomorrow to that day (today's is in the balance already), less the payments
 * so far, the savings asked for by then (`savings`) and the daily allowance for the days from today up to the day before it: `perDayCents` for those up to
 * `periodEnd` (today included, so at most the days left), after it that of the period a day lies in (`later`).
 * Nothing without a balance, or on a row without an amount. `received`: incomes that came early, so they are in the balance.
 * `openCents`: bills that have passed and are not booked yet; they are still in the balance, so they come off from the start.
 */
export function dueList(i: DueInput & { days?: number }): DueItem[] {
  const until = addDays(i.today, i.days ?? DUE_DAYS);
  const money = moneyAhead(i);
  const listed = i.payments
    .filter((p) => p.target.type !== 'calendar' && p.day >= i.today && p.day <= until)
    .sort((a, b) => a.day.localeCompare(b.day) || ORDER[a.source] - ORDER[b.source] || a.label.localeCompare(b.label));
  let paid = 0;
  return listed.map((p) => {
    const row = { ...p, certain: p.certain !== false };
    if (p.amountCents == null || i.balanceNowCents == null) return { ...row, leftAfterCents: null, short: false };
    paid += p.amountCents;
    const leftAfterCents = leftWith(money, p.day, paid)!;
    return { ...row, leftAfterCents, short: leftAfterCents < 0 };
  });
}
