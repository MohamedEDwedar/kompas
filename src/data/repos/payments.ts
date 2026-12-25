import type { Db } from '../db';
import { calendarReminders } from './agenda';
import { currentCycle, loadCycleInputs } from './engineInputs';
import { loadInstalmentFacts } from './liabilities';
import type { AgendaPayment } from '@/engine/agenda';
import { commitmentPayments, liabilityPayments, reminderPayments } from '@/engine/agendaPayments';
import { cycleQuantities, type CycleInputs, type CycleQuantities } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';
import { DUE_DAYS, dueList, type DueItem } from '@/engine/due';
import { addDays, amsterdamDay } from '@/lib/dateMath';

/**
 * The coming payments of `days` from `now`, the one source of the Agenda and of Plan → Due, so the two show the same ones.
 * The fixed costs are the cycle engine's own inputs: a shared one shows your share and one already paid this period is left out.
 */
export async function loadPayments(db: Db, now: Date, days: number): Promise<{ today: string; cycle: Cycle; salaryDates: string[]; inputs: CycleInputs; payments: AgendaPayment[] }> {
  const today = amsterdamDay(now);
  const to = addDays(today, days);
  const { cycle, salaryDates } = await currentCycle(db, now);
  const [inputs, facts, reminders] = await Promise.all([loadCycleInputs(db, cycle), loadInstalmentFacts(db), calendarReminders(db)]);
  const payments = [
    ...commitmentPayments({ commitments: inputs.commitments, paidIds: new Set(inputs.paidCommitmentIds), cycle, today, to }),
    ...liabilityPayments(facts, today, to),
    ...reminderPayments(reminders, today, to),
  ];
  return { today, cycle, salaryDates, inputs, payments };
}

/** Plan → Due: loadPayments' list with what is left after each row, from the balance and the period's daily allowance. */
export async function loadDue(db: Db, now: Date, days = DUE_DAYS): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null }> {
  const { today, cycle, salaryDates, inputs, payments } = await loadPayments(db, now, days);
  const q = cycleQuantities(inputs);
  // A period that starts on a real salary date: that salary (up to 3 days early) is in the balance, its payday adds nothing.
  const main = salaryDates.includes(cycle.start) ? inputs.incomes.find((i) => i.isPrimary) : undefined;
  const items = dueList({
    payments, today, days, incomes: inputs.incomes, balanceNowCents: inputs.balanceNowCents, perDayCents: q.perDayCents,
    received: main && { incomeId: main.id, until: addDays(cycle.start, 3) },
  });
  return { items, cycle, q, balanceNowCents: inputs.balanceNowCents };
}
