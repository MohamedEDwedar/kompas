import { addDays, daysBetween } from '@/lib/dateMath';
import type { AgendaPayment, PaymentSource } from './agenda';
import { incomeBetween, type IncomeRow } from './budget';

// Plan → Due (spec section 5): every coming payment in date order, certain or likely, with what is left after each. It dates
// nothing itself: it takes the Agenda's own payments (agendaPayments.ts), so the two always agree. Pure.
export const DUE_DAYS = 60;
export interface DueItem extends AgendaPayment { certain: boolean; leftAfterCents: number | null; short: boolean }

/** The ordinary amount per day of a period: what it has for variable spending, spent or not, over its days. */
export const ordinaryPerDayCents = (q: { safeCents: number; variableSpentCents: number }, days: number): number => Math.round(Math.max(0, q.safeCents + q.variableSpentCents) / days);

/** What only this period's income holds, and a later one does not: its yearly incomes and every four-weekly payment after the first. */
export function onlyThisPeriodCents(incomes: readonly IncomeRow[], period: { start: string; end: string }): number {
  return incomes.reduce((sum, i) => {
    if (i.cadence !== 'yearly' && i.cadence !== 'fourweekly') return sum;
    const brought = incomeBetween([i], period.start, period.end);
    return sum + (i.cadence === 'yearly' ? brought : Math.max(0, brought - i.amountCents));
  }, 0);
}

/** An amount Kompas asks to move to savings, on the day it asks. */
export interface SavingAsked { day: string; cents: number }
/** What is still to be moved of this period's savings, from today on, and the whole amount again on every later payday (`paydays`). What is moved more than was asked is no advance on the next. */
export const savingsAsked = (i: { today: string; targetCents: number; movedCents: number; paydays: readonly string[] }): SavingAsked[] =>
  [{ day: i.today, cents: Math.max(0, i.targetCents - i.movedCents) }, ...i.paydays.map((day) => ({ day, cents: i.targetCents }))].filter((x) => x.cents > 0);

/**
 * The money of the coming days as Plan → Due counts it, the one base of Due and of "Can I afford it?". `allowance`: the amount per day for
 * daily life up to and including `until`, ascending; the last one also holds after its day.
 */
export interface MoneyAhead {
  today: string; payments: readonly AgendaPayment[]; incomes: readonly IncomeRow[]; balanceNowCents: number | null; openCents: number;
  received?: { incomeId: number; until: string }; savings: readonly SavingAsked[]; allowance: readonly { until: string; perDayCents: number }[];
}
interface DueInput { payments: readonly AgendaPayment[]; today: string; incomes: readonly IncomeRow[]; balanceNowCents: number | null; perDayCents: number; received?: { incomeId: number; until: string }; savings?: readonly SavingAsked[]; openCents?: number; periodEnd?: string; nextPerDayCents?: number }

/** The same money with its amounts per day in a row: `perDayCents` up to and including `periodEnd`, `nextPerDayCents` after it. */
export const moneyAhead = (i: DueInput): MoneyAhead => ({
  today: i.today, payments: i.payments, incomes: i.incomes, balanceNowCents: i.balanceNowCents, openCents: i.openCents ?? 0, received: i.received, savings: i.savings ?? [],
  allowance: [...(i.periodEnd == null ? [] : [{ until: i.periodEnd, perDayCents: i.perDayCents }]), { until: i.periodEnd ?? i.today, perDayCents: i.periodEnd == null ? i.perDayCents : i.nextPerDayCents ?? i.perDayCents }],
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
  const income = m.incomes.reduce((sum, i) => sum + incomeBetween([i], i.id === m.received?.incomeId && m.received.until >= tomorrow ? addDays(m.received.until, 1) : tomorrow, day), 0);
  const saved = m.savings.reduce((sum, s) => (s.day <= day ? sum + s.cents : sum), 0);
  return m.balanceNowCents + income - m.openCents - paidCents - saved - spentBefore(m, day);
}

/** What is left on `day`, every payment up to and including that day paid: Due's "Left after". Null without a balance. */
export const leftAfterOn = (m: MoneyAhead, day: string): number | null =>
  leftWith(m, day, m.payments.reduce((sum, p) => (p.target.type !== 'calendar' && p.day >= m.today && p.day <= day ? sum + (p.amountCents ?? 0) : sum), 0));

// Within a day. A calendar reminder carries no money and is not listed.
const ORDER: Record<PaymentSource, number> = { fixed_cost: 0, outstanding: 1, contract_notice: 2, yearly_cost: 3 };

/**
 * `payments` from today to `days` on. Left after = the balance, plus the income from tomorrow to that day (today's is in the
 * balance already), less the payments so far, the savings asked for by then (`savings`) and the daily allowance for the days from today up to the day before it:
 * `perDayCents` for those up to `periodEnd` (today included, so at most the days left), `nextPerDayCents` for the rest (this period's amount
 * swings at its end, so it says nothing about a later one).
 * Nothing without a balance, or on a row without an amount. `received`: that income came early and is in the balance, so its paydays up to `until` add nothing.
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
