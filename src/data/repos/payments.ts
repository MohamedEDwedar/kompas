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
import { DUE_DAYS, dueInput, dueList, laterQuantities, type DueItem, type SavingAsked } from '@/engine/due';
import { EARLY_DAYS, LATE_DAYS, savingDays, SEEN_DAYS, type Received } from '@/engine/incomeDay';
import { paidWindowDays } from '@/engine/paidWindow';
import { addDays, amsterdamDay } from '@/lib/dateMath';

type BankRow = [kind: 'debit' | 'income' | 'saved' | 'ahead', id: number, day: string, of: number | string | null, unlinked: string | null];
/** One row per income that came in the last SEEN_DAYS: its newest credit, the payer's newest of any amount, and the newest that could be it and belongs to no income. */
const incomeSeen = (today: string) => sql`select 'income', s.id, max(case when ${IS_INCOME} then t.booking_date end), max(t.booking_date),
      (select max(o.booking_date) from transactions o where o.booking_date >= ${addDays(today, -(LATE_DAYS + EARLY_DAYS))} and o.booking_date <= ${today}
        and o.amount_cents > 0 and o.amount_cents * 2 >= s.amount_cents and o.income_source_id is null and o.merchant_key <> 'transfer:own') from income_sources s join transactions t on t.income_source_id = s.id
      where s.active = 1 and t.booking_date >= ${addDays(today, -SEEN_DAYS)} and t.booking_date <= ${today} and t.amount_cents > 0 group by s.id`;
const receivedOf = (rows: readonly BankRow[]): Received[] => rows.flatMap(([kind, incomeId, day, of, unlinked]) => (kind === 'income' && day ? [{ incomeId, until: addDays(day, EARLY_DAYS), credited: String(of), ...(unlinked && { unlinked }) }] : []));
/** The same on its own, for the notices (alerts/context.ts). */
export const loadReceived = async (db: Db, today: string): Promise<Received[]> => receivedOf(await db.values<BankRow>(incomeSeen(today)));

/**
 * What the bank has seen. `debitDays`: the booking days of each fixed cost's linked debits that can pay a day from 14 days ago on (a bill that passed and is
 * still open, and everything ahead). `received`: the incomes that came in the last SEEN_DAYS, each up to EARLY_DAYS after its newest credit.
 * With each the newest credit that could be it and belongs to no income (`unlinked`).
 * `savedCents`: moved to savings in the period; `aheadCents`: with the salary of the next one, which came early (savingDays).
 */
async function bankSide(db: Db, today: string, cycle: Cycle, salaryDates: readonly string[]): Promise<{ debitDays: Map<number, string[]>; received: Received[]; savedCents: number; aheadCents: number }> {
  const days = savingDays(cycle, salaryDates);
  const rows = await db.values<BankRow>(sql`
    select 'debit', commitment_id, booking_date, null, null from transactions where commitment_id is not null and booking_date >= ${addDays(today, -2 * paidWindowDays('yearly'))} and amount_cents < 0
    union all ${incomeSeen(today)}
    union all select 'saved', 0, '', -sum(amount_cents), null from transactions where booking_date >= ${days.start} and booking_date <= ${days.end} and ${SAVED}
    union all select 'ahead', 0, '', -sum(amount_cents), null from transactions where booking_date > ${days.end} and booking_date <= ${cycle.end} and ${SAVED}`);
  const debitDays = new Map<number, string[]>();
  let savedCents = 0, aheadCents = 0;
  for (const [kind, id, day, of] of rows) {
    if (kind === 'saved') savedCents = Number(of ?? 0);
    else if (kind === 'ahead') aheadCents = Number(of ?? 0);
    else if (kind === 'income') continue;
    else if (debitDays.has(id)) debitDays.get(id)!.push(day);
    else debitDays.set(id, [day]);
  }
  return { debitDays, received: receivedOf(rows), savedCents, aheadCents };
}

/**
 * The coming payments of `days` from `now`, the one source of the Agenda and of Plan → Due, so the two show the same ones.
 * The fixed costs are the cycle engine's own inputs: a shared one shows your share. A day a debit has paid already is left out.
 */
export async function loadPayments(db: Db, now: Date, days: number): Promise<{ today: string; cycle: Cycle; payday: number | null; salaryDates: string[]; inputs: CycleInputs; debitDays: Map<number, string[]>; received: Received[]; savedCents: number; aheadCents: number; facts: LiabilityFacts[]; payments: AgendaPayment[] }> {
  const today = amsterdamDay(now);
  const to = addDays(today, days);
  const { cycle, payday, salaryDates } = await currentCycle(db, now);
  const [inputs, facts, reminders, bank] = await Promise.all([loadCycleInputs(db, cycle), loadInstalmentFacts(db), calendarReminders(db), bankSide(db, today, cycle, salaryDates)]);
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

/** Plan → Due: loadPayments' list with what is left after each row, from the balance, the savings still to be moved (`savings`) and the daily allowance of each period. */
export async function loadDue(db: Db, now: Date, days = DUE_DAYS): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null; openCents: number; savings: readonly SavingAsked[] }> {
  const loaded = await loadPayments(db, now, days);
  const { today, cycle, payday, inputs, facts, payments } = loaded;
  const q = cycleQuantities(inputs);
  const openCents = openCentsOf(loaded);
  const later = cyclesAfter(payday, cycle, addDays(today, days)).map((c) => ({ start: c.start, end: c.end, perDayCents: laterQuantities(inputs, facts, c).perDayCents }));
  const input = dueInput({ ...loaded, openCents }, payments, q.perDayCents, later);
  return { items: dueList({ ...input, days }), cycle, q, balanceNowCents: inputs.balanceNowCents, openCents, savings: input.savings ?? [] };
}
