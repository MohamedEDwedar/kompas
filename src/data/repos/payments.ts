import { sql } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarReminders } from './agenda';
import { currentCycle, loadCycleInputs, SAVED } from './engineInputs';
import { loadInstalmentFacts } from './liabilities';
import type { AgendaPayment } from '@/engine/agenda';
import { commitmentPayments, lateInstalmentCents, liabilityPayments, reminderPayments } from '@/engine/agendaPayments';
import { cycleQuantities, type CycleInputs, type CycleQuantities } from '@/engine/budget';
import { cycleContaining, type Cycle } from '@/engine/cycle';
import type { LiabilityFacts } from '@/engine/outstanding';
import { DUE_DAYS, dueList, onlyThisPeriodCents, ordinaryPerDayCents, savingsAsked, type DueItem } from '@/engine/due';
import { occurrencesBetween } from '@/engine/occurrence';
import { debitPays, paidWindowDays } from '@/engine/paidWindow';
import { addDays, amsterdamDay } from '@/lib/dateMath';

/**
 * What the bank has seen. `debitDays`: the booking days of each fixed cost's linked debits that can pay a day from 14 days ago on (a bill that passed and is
 * still open, and everything ahead). `savedCents`: moved to savings in the period.
 */
async function bankSide(db: Db, today: string, cycle: Cycle): Promise<{ debitDays: Map<number, string[]>; savedCents: number }> {
  const rows = await db.values<[id: number | null, day: string | null, savedCents: number | null]>(sql`
    select commitment_id, booking_date, null from transactions where commitment_id is not null and booking_date >= ${addDays(today, -2 * paidWindowDays('yearly'))} and amount_cents < 0
    union all select null, null, -sum(amount_cents) from transactions where booking_date >= ${cycle.start} and booking_date <= ${cycle.end} and ${SAVED}`);
  const debitDays = new Map<number, string[]>();
  let savedCents = 0;
  for (const [id, day, cents] of rows) {
    if (id == null || day == null) { savedCents = Number(cents ?? 0); continue; }
    const have = debitDays.get(id);
    if (have) have.push(day);
    else debitDays.set(id, [day]);
  }
  return { debitDays, savedCents };
}

/**
 * The coming payments of `days` from `now`, the one source of the Agenda and of Plan → Due, so the two show the same ones.
 * The fixed costs are the cycle engine's own inputs: a shared one shows your share. A day a debit has paid already is left out.
 */
export async function loadPayments(db: Db, now: Date, days: number): Promise<{ today: string; cycle: Cycle; payday: number | null; salaryDates: string[]; inputs: CycleInputs; debitDays: Map<number, string[]>; savedCents: number; facts: LiabilityFacts[]; payments: AgendaPayment[] }> {
  const today = amsterdamDay(now);
  const to = addDays(today, days);
  const { cycle, payday, salaryDates } = await currentCycle(db, now);
  const [inputs, facts, reminders, { debitDays, savedCents }] = await Promise.all([loadCycleInputs(db, cycle), loadInstalmentFacts(db), calendarReminders(db), bankSide(db, today, cycle)]);
  const payments = [
    ...commitmentPayments({ commitments: inputs.commitments, paidIds: new Set(inputs.paidCommitmentIds), debitDays, cycle, today, to }),
    ...liabilityPayments(facts, today, to),
    ...reminderPayments(reminders, today, to),
  ];
  return { today, cycle, payday, salaryDates, inputs, debitDays, savedCents, facts, payments };
}

/** The first days of the periods after `cycle` up to `to`: the paydays on which Kompas asks for the savings again. */
function laterPaydays(payday: number | null, cycle: Cycle, to: string): string[] {
  const out: string[] = [];
  for (let day = addDays(cycle.end, 1); day <= to; day = addDays(cycleContaining(payday, day).end, 1)) out.push(day);
  return out;
}

/** Plan → Due: loadPayments' list with what is left after each row, from the balance, the savings still to be moved and the period's daily allowance. */
export async function loadDue(db: Db, now: Date, days = DUE_DAYS): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null; openCents: number }> {
  const { today, cycle, payday, salaryDates, inputs, debitDays, savedCents, facts, payments } = await loadPayments(db, now, days);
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
    savings: savingsAsked({ today, targetCents: inputs.savingsTargetCents, movedCents: savedCents, paydays: laterPaydays(payday, cycle, addDays(today, days)) }),
  });
  return { items, cycle, q, balanceNowCents: inputs.balanceNowCents, openCents };
}
