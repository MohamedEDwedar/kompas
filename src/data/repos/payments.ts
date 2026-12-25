import { sql } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarReminders } from './agenda';
import { currentCycle, IS_INCOME, loadCycleInputs, SAVED } from './engineInputs';
import { loadInstalmentFacts } from './liabilities';
import type { AgendaPayment } from '@/engine/agenda';
import { commitmentPayments, lateInstalmentCents, liabilityPayments, reminderPayments, unbookedBills } from '@/engine/agendaPayments';
import { cycleQuantities, type CycleInputs, type CycleQuantities } from '@/engine/budget';
import { cyclesAfter, type Cycle } from '@/engine/cycle';
import type { LiabilityFacts } from '@/engine/outstanding';
import { DUE_DAYS, dueInput, dueList, EARLY_DAYS, laterQuantities, type DueItem, type Received } from '@/engine/due';
import { paidWindowDays } from '@/engine/paidWindow';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { addDays, amsterdamDay } from '@/lib/dateMath';

/**
 * What the bank has seen. `debitDays`: the booking days of each fixed cost's linked debits that can pay a day from 14 days ago on (a bill that passed and is
 * still open, and everything ahead). `received`: the incomes that came from EARLY_DAYS before the period on, each up to EARLY_DAYS after its newest credit.
 * `savedCents`: moved to savings in the period, to a savings account of the owner or, when Kompas does not have that account, filed under Savings.
 */
async function bankSide(db: Db, today: string, cycle: Cycle): Promise<{ debitDays: Map<number, string[]>; received: Received[]; savedCents: number }> {
  const rows = await db.values<[kind: 'debit' | 'income' | 'saved', id: number, day: string, cents: number | null]>(sql`
    select 'debit', commitment_id, booking_date, null from transactions where commitment_id is not null and booking_date >= ${addDays(today, -2 * paidWindowDays('yearly'))} and amount_cents < 0
    union all select 'income', s.id, max(t.booking_date), null from income_sources s join transactions t on t.income_source_id = s.id
      where s.active = 1 and t.booking_date >= ${addDays(cycle.start, -EARLY_DAYS)} and t.booking_date <= ${today} and ${IS_INCOME} group by s.id
    union all select 'saved', 0, '', -sum(amount_cents) from transactions where booking_date >= ${cycle.start} and booking_date <= ${cycle.end}
      and (${SAVED} or (amount_cents < 0 and category_id = (select id from categories where key = ${CATEGORY_KEY.savings})))`);
  const debitDays = new Map<number, string[]>();
  const received: Received[] = [];
  let savedCents = 0;
  for (const [kind, id, day, cents] of rows) {
    if (kind === 'saved') savedCents = Number(cents ?? 0);
    else if (kind === 'income') received.push({ incomeId: id, until: addDays(day, EARLY_DAYS) });
    else if (debitDays.has(id)) debitDays.get(id)!.push(day);
    else debitDays.set(id, [day]);
  }
  return { debitDays, received, savedCents };
}

/**
 * The coming payments of `days` from `now`, the one source of the Agenda and of Plan → Due, so the two show the same ones.
 * The fixed costs are the cycle engine's own inputs: a shared one shows your share. A day a debit has paid already is left out.
 */
export async function loadPayments(db: Db, now: Date, days: number): Promise<{ today: string; cycle: Cycle; payday: number | null; salaryDates: string[]; inputs: CycleInputs; debitDays: Map<number, string[]>; received: Received[]; savedCents: number; facts: LiabilityFacts[]; payments: AgendaPayment[] }> {
  const today = amsterdamDay(now);
  const to = addDays(today, days);
  const { cycle, payday, salaryDates } = await currentCycle(db, now);
  const [inputs, facts, reminders, bank] = await Promise.all([loadCycleInputs(db, cycle), loadInstalmentFacts(db), calendarReminders(db), bankSide(db, today, cycle)]);
  const payments = [
    ...commitmentPayments({ commitments: inputs.commitments, paidIds: inputs.paidCommitmentIds, debitDays: bank.debitDays, cycle, today, to }),
    ...liabilityPayments(facts, today, to),
    ...reminderPayments(reminders, today, to),
  ];
  return { today, cycle, payday, salaryDates, inputs, ...bank, facts, payments };
}

/** Gone but still in the balance: bills just past with no debit yet, and the pay-later parts past their day that their order still holds open. */
const openCentsOf = ({ today, inputs, debitDays, facts }: Pick<Awaited<ReturnType<typeof loadPayments>>, 'today' | 'inputs' | 'debitDays' | 'facts'>): number =>
  lateInstalmentCents(facts, today) + unbookedBills(inputs.commitments, debitDays, today).reduce((sum, b) => sum + b.amountCents, 0);

/** Plan → Due: loadPayments' list with what is left after each row, from the balance, the savings still to be moved and the daily allowance of each period. */
export async function loadDue(db: Db, now: Date, days = DUE_DAYS): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null; openCents: number }> {
  const loaded = await loadPayments(db, now, days);
  const { today, cycle, payday, inputs, facts, payments } = loaded;
  const q = cycleQuantities(inputs);
  const openCents = openCentsOf(loaded);
  const later = cyclesAfter(payday, cycle, addDays(today, days)).map((c) => ({ start: c.start, end: c.end, perDayCents: laterQuantities(inputs, facts, c).perDayCents }));
  const items = dueList({ ...dueInput({ ...loaded, openCents }, payments, q.perDayCents, later), days });
  return { items, cycle, q, balanceNowCents: inputs.balanceNowCents, openCents };
}
