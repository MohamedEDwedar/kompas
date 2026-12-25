import { addDays, daysBetween } from '@/lib/dateMath';
import type { AgendaPayment, PaymentSource } from './agenda';
import { incomeBetween, type IncomeRow } from './budget';

// Plan → Due (spec section 5): every coming payment in date order, certain or likely, with what is left after each. It dates
// nothing itself: it takes the Agenda's own payments (agendaPayments.ts), so the two always agree. Pure.
export const DUE_DAYS = 60;
export interface DueItem extends AgendaPayment { certain: boolean; leftAfterCents: number | null; short: boolean }

/** The ordinary amount per day of a period: what it has for variable spending, spent or not, over its days. */
export const ordinaryPerDayCents = (q: { safeCents: number; variableSpentCents: number }, days: number): number => Math.round(Math.max(0, q.safeCents + q.variableSpentCents) / days);

// Within a day. A calendar reminder carries no money and is not listed.
const ORDER: Record<PaymentSource, number> = { fixed_cost: 0, outstanding: 1, contract_notice: 2, yearly_cost: 3 };

/**
 * `payments` from today to `days` on. Left after = the balance, plus the income from tomorrow to that day (today's is in the
 * balance already), less the payments so far and the daily allowance for the days until then: `perDayCents` up to and including
 * `periodEnd`, `nextPerDayCents` for the days after it (this period's amount swings at its end, so it says nothing about a later one).
 * Nothing without a balance, or on a row without an amount. `received`: that income came early and is in the balance, so its paydays up to `until` add nothing.
 * `openCents`: bills that have passed and are not booked yet; they are still in the balance, so they come off from the start.
 */
export function dueList(i: { payments: readonly AgendaPayment[]; today: string; days?: number; incomes: readonly IncomeRow[]; balanceNowCents: number | null; perDayCents: number; received?: { incomeId: number; until: string }; openCents?: number; periodEnd?: string; nextPerDayCents?: number }): DueItem[] {
  const until = addDays(i.today, i.days ?? DUE_DAYS);
  const tomorrow = addDays(i.today, 1);
  const early = i.incomes.filter((x) => x.id === i.received?.incomeId);
  const others = i.incomes.filter((x) => x.id !== i.received?.incomeId);
  const afterReceived = i.received && i.received.until >= tomorrow ? addDays(i.received.until, 1) : tomorrow;
  const listed = i.payments
    .filter((p) => p.target.type !== 'calendar' && p.day >= i.today && p.day <= until)
    .sort((a, b) => a.day.localeCompare(b.day) || ORDER[a.source] - ORDER[b.source] || a.label.localeCompare(b.label));
  const allowance = (day: string) => {
    const end = i.periodEnd != null && i.periodEnd < day ? i.periodEnd : day;
    return i.perDayCents * daysBetween(i.today, end) + (i.nextPerDayCents ?? i.perDayCents) * daysBetween(end, day);
  };
  let paid = i.openCents ?? 0;
  return listed.map((p) => {
    const row = { ...p, certain: p.certain !== false };
    if (p.amountCents == null || i.balanceNowCents == null) return { ...row, leftAfterCents: null, short: false };
    paid += p.amountCents;
    const leftAfterCents = i.balanceNowCents + incomeBetween(others, tomorrow, p.day) + incomeBetween(early, afterReceived, p.day) - paid - allowance(p.day);
    return { ...row, leftAfterCents, short: leftAfterCents < 0 };
  });
}
