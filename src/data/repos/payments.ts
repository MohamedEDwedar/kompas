import { and, gte, isNotNull, lt } from 'drizzle-orm';
import type { Db } from '../db';
import { transactions } from '../schema';
import { calendarReminders } from './agenda';
import { currentCycle, loadCycleInputs } from './engineInputs';
import { loadInstalmentFacts } from './liabilities';
import type { AgendaPayment } from '@/engine/agenda';
import { commitmentPayments, lateInstalmentCents, liabilityPayments, reminderPayments } from '@/engine/agendaPayments';
import { cycleQuantities, type CycleInputs, type CycleQuantities } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';
import type { LiabilityFacts } from '@/engine/outstanding';
import { DUE_DAYS, dueList, onlyThisPeriodCents, ordinaryPerDayCents, type DueItem } from '@/engine/due';
import { occurrencesBetween } from '@/engine/occurrence';
import { debitPays, paidWindowDays } from '@/engine/paidWindow';
import { addDays, amsterdamDay } from '@/lib/dateMath';

/**
 * The booking days of each fixed cost's linked debits that can pay a day from 14 days ago on (a bill that passed and is still open,
 * and everything ahead).
 */
async function linkedDebitDays(db: Db, today: string): Promise<Map<number, string[]>> {
  const rows = await db.select({ id: transactions.commitmentId, day: transactions.bookingDate }).from(transactions)
    .where(and(isNotNull(transactions.commitmentId), gte(transactions.bookingDate, addDays(today, -2 * paidWindowDays('yearly'))), lt(transactions.amountCents, 0)));
  const days = new Map<number, string[]>();
  for (const r of rows) {
    const have = days.get(r.id!);
    if (have) have.push(r.day);
    else days.set(r.id!, [r.day]);
  }
  return days;
}

/**
 * The coming payments of `days` from `now`, the one source of the Agenda and of Plan → Due, so the two show the same ones.
 * The fixed costs are the cycle engine's own inputs: a shared one shows your share. A day a debit has paid already is left out.
 */
export async function loadPayments(db: Db, now: Date, days: number): Promise<{ today: string; cycle: Cycle; salaryDates: string[]; inputs: CycleInputs; debitDays: Map<number, string[]>; facts: LiabilityFacts[]; payments: AgendaPayment[] }> {
  const today = amsterdamDay(now);
  const to = addDays(today, days);
  const { cycle, salaryDates } = await currentCycle(db, now);
  const [inputs, facts, reminders, debitDays] = await Promise.all([loadCycleInputs(db, cycle), loadInstalmentFacts(db), calendarReminders(db), linkedDebitDays(db, today)]);
  const payments = [
    ...commitmentPayments({ commitments: inputs.commitments, paidIds: new Set(inputs.paidCommitmentIds), debitDays, cycle, today, to }),
    ...liabilityPayments(facts, today, to),
    ...reminderPayments(reminders, today, to),
  ];
  return { today, cycle, salaryDates, inputs, debitDays, facts, payments };
}

/** Plan → Due: loadPayments' list with what is left after each row, from the balance and the period's daily allowance. */
export async function loadDue(db: Db, now: Date, days = DUE_DAYS): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null; openCents: number }> {
  const { today, cycle, salaryDates, inputs, debitDays, facts, payments } = await loadPayments(db, now, days);
  const q = cycleQuantities(inputs);
  // A period that starts on a real salary date: that salary (up to 3 days early) is in the balance, its payday adds nothing.
  const main = salaryDates.includes(cycle.start) ? inputs.incomes.find((i) => i.isPrimary) : undefined;
  // Still in the balance: bills just past with no debit yet, of the costs the bank can match (past their window the app asks about
  // them), and the pay-later parts past their day that their order still holds open.
  const openCents = lateInstalmentCents(facts, today) + inputs.commitments.filter((c) => c.matchable).reduce((sum, c) => sum + c.amountCents * occurrencesBetween(c, addDays(today, -paidWindowDays(c.cadence)), addDays(today, -1))
    .filter((due) => !debitDays.get(c.id)?.some((d) => debitPays(d, due, c.cadence))).length, 0);
  const items = dueList({
    payments, today, days, incomes: inputs.incomes, balanceNowCents: inputs.balanceNowCents, perDayCents: q.perDayCents, openCents,
    periodEnd: cycle.end,
    // Not what only this period has: its extra income, and the part of its bills that was not set aside yet.
    nextPerDayCents: ordinaryPerDayCents({ safeCents: q.safeCents + q.unreservedCents - onlyThisPeriodCents(inputs.incomes, cycle), variableSpentCents: q.variableSpentCents }, cycle.days),
    received: main && { incomeId: main.id, until: addDays(cycle.start, 3) },
  });
  return { items, cycle, q, balanceNowCents: inputs.balanceNowCents, openCents };
}
