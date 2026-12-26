import { sql } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarReminders } from './agenda';
import { currentCycle, IS_INCOME, loadCycleInputs, SAVED_AWAY } from './engineInputs';
import { planOf } from './goals';
import { loadInstalmentFacts } from './liabilities';
import type { AgendaPayment } from '@/engine/agenda';
import { commitmentPayments, lateInstalmentCents, liabilityPayments, reminderPayments, unbookedBills } from '@/engine/agendaPayments';
import { cycleQuantities, type CycleInputs, type CycleQuantities } from '@/engine/budget';
import { cyclesAfter, type Cycle } from '@/engine/cycle';
import type { LiabilityFacts } from '@/engine/outstanding';
import { DUE_DAYS, dueInput, dueList, laterQuantities, type DueItem, type SavingAsked, type SavingFacts } from '@/engine/due';
import { EARLY_DAYS, LATE_DAYS, savingDays, SEEN_DAYS, type Received } from '@/engine/incomeDay';
import { paidWindowDays } from '@/engine/paidWindow';
import { addDays, amsterdamDay, amsterdamWindow } from '@/lib/dateMath';

/** A thing marked bought and not seen on the bank comes off the money for this many days, also when payday starts a new period in between (C7, C-18). */
const BOUGHT_DAYS = 14;

/** `text`: the day of a debit, of an income or from which on was moved (none: no plan runs), or the plans as JSON. `of`: an amount, or of an income the payer's newest day. */
type BankRow = [kind: 'debit' | 'income' | 'saved' | 'ahead' | 'moved' | 'bought' | 'plans', id: number, text: string | null, of: number | string | null, unlinked: string | null];
/** One row per income that came in the last SEEN_DAYS: its newest credit, the payer's newest of any amount, and the newest that could be it and belongs to no income. */
const incomeSeen = (today: string) => sql`select 'income', s.id, max(case when ${IS_INCOME} then t.booking_date end), max(t.booking_date),
      (select max(o.booking_date) from transactions o where o.booking_date >= ${addDays(today, -(LATE_DAYS + EARLY_DAYS))} and o.booking_date <= ${today}
        and o.amount_cents > 0 and o.amount_cents * 2 >= s.amount_cents and o.income_source_id is null and o.merchant_key <> 'transfer:own') from income_sources s join transactions t on t.income_source_id = s.id
      where s.active = 1 and t.booking_date >= ${addDays(today, -SEEN_DAYS)} and t.booking_date <= ${today} and t.amount_cents > 0 group by s.id`;
const receivedOf = (rows: readonly BankRow[]): Received[] => rows.flatMap(([kind, incomeId, day, of, unlinked]) => (kind === 'income' && day ? [{ incomeId, until: addDays(day, EARLY_DAYS), credited: String(of), ...(unlinked && { unlinked }) }] : []));
/** The same on its own, for the notices (alerts/context.ts). */
export const loadReceived = async (db: Db, today: string): Promise<Received[]> => receivedOf(await db.values<BankRow>(incomeSeen(today)));

interface BankSide extends SavingFacts { debitDays: Map<number, string[]>; received: Received[]; boughtCents: number }
type PlanGoal = Parameters<typeof planOf>[0] & { id: number; label: string; running: number };
/**
 * What the bank has and has not seen. `debitDays`: the booking days of each fixed cost's linked debits that can pay a day from 14 days ago on (a bill that passed
 * and is still open, and everything ahead). `received`: the incomes that came in the last SEEN_DAYS, each up to EARLY_DAYS after its newest credit, with the newest
 * credit that could be it and belongs to no income (`unlinked`). `boughtCents`: the things marked bought whose debit is not in, of this period and of the last
 * BOUGHT_DAYS. What is put aside: SavingFacts.
 */
async function bankSide(db: Db, today: string, cycle: Cycle, salaryDates: readonly string[]): Promise<BankSide> {
  const days = savingDays(cycle, salaryDates), bought = addDays(today, -BOUGHT_DAYS);
  // A plan starts on a payday; what is moved for it goes with the salary, which can come up to three days before, or up to EARLY_DAYS before Christmas: then it counts from the
  // day the salary came, not from ten days before in every case, for that would take the period before's savings for the plan's. `beside`: the first plan that runs, and those
  // that ran beside it or beside one that did (C-73). One that was closed ends on the day before a period, its wish later: until it was bought it ran on, and its money came back then.
  const rows = await db.values<BankRow>(sql`
    select 'debit', commitment_id, booking_date, null, null from transactions where commitment_id is not null and booking_date >= ${addDays(today, -2 * paidWindowDays('yearly'))} and amount_cents < 0
    union all ${incomeSeen(today)}
    union all select 'saved', 0, '', -sum(amount_cents), null from transactions where booking_date >= ${days.start} and booking_date <= ${days.end} and amount_cents < 0 and ${SAVED_AWAY}
    union all select 'ahead', 0, '', -sum(amount_cents), null from transactions where booking_date > ${days.end} and booking_date <= ${cycle.end} and amount_cents < 0 and ${SAVED_AWAY}
    union all select 'moved', 0, since, (select -sum(amount_cents) from transactions where booking_date <= ${today} and ${SAVED_AWAY}
        and booking_date >= min(date(since, '-3 day'), coalesce((select max(value) from json_each(${JSON.stringify(salaryDates)}) where value < since and value >= date(since, ${`-${EARLY_DAYS} day`})
          and not exists (select 1 from json_each(${JSON.stringify(salaryDates)}) where value between since and date(since, ${`+${LATE_DAYS} day`}))), since))), null
      from (with recursive beside(day) as (select min(starts_on) from goals where starts_on is not null and active = 1
        union select g.starts_on from beside b join goals g on g.starts_on < b.day
          and max(g.deadline, coalesce((select substr(max(w.decided_at), 1, 10) from wishlist w where w.goal_id = g.id), '')) >= date(b.day, '-4 day'))
        select min(day) as since from beside)
    union all select 'bought', 0, '', sum(amount_cents), null from wishlist where status = 'bought' and transaction_id is null and decided_at >= ${amsterdamWindow(cycle.start < bought ? cycle.start : bought, today).from}
    union all select 'plans', 0, json_group_array(json_object('id', id, 'label', label, 'startsOn', starts_on, 'deadline', deadline, 'monthlyContributionCents', monthly_contribution_cents, 'targetCents', target_cents, 'running', active)), null, null
      from goals where starts_on is not null`);
  const side: BankSide = { debitDays: new Map(), received: receivedOf(rows), plans: [], savedCents: 0, aheadCents: 0, movedCents: 0, movedSince: null, boughtCents: 0 };
  for (const [kind, id, text, of] of rows) {
    if (kind === 'income') continue;
    else if (kind === 'saved') side.savedCents = Number(of ?? 0);
    else if (kind === 'ahead') side.aheadCents = Number(of ?? 0);
    else if (kind === 'moved') { side.movedCents = Number(of ?? 0); side.movedSince = text; }
    else if (kind === 'bought') side.boughtCents = Number(of ?? 0);
    else if (kind === 'plans') side.plans = (JSON.parse(text!) as PlanGoal[]).flatMap((g) => { const p = planOf(g); return p ? [{ ...p, id: g.id, label: g.label, running: !!g.running }] : []; });
    else if (side.debitDays.has(id)) side.debitDays.get(id)!.push(text!);
    else side.debitDays.set(id, [text!]);
  }
  return side;
}

/**
 * The coming payments of `days` from `now`, the one source of the Agenda and of Plan → Due, so the two show the same ones.
 * The fixed costs are the cycle engine's own inputs: a shared one shows your share. A day a debit has paid already is left out.
 */
export async function loadPayments(db: Db, now: Date, days: number): Promise<{ today: string; cycle: Cycle; payday: number | null; salaryDates: string[]; inputs: CycleInputs; facts: LiabilityFacts[]; payments: AgendaPayment[] } & BankSide> {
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

/**
 * Gone but still in the balance, for Due and for "Can I afford it?" alike: bills just past with no debit yet, the pay-later parts past their day that their order
 * still holds open, and the things marked bought whose debit is not in (C7, P-11).
 */
export const openCentsOf = ({ today, inputs, debitDays, facts, boughtCents }: Pick<Awaited<ReturnType<typeof loadPayments>>, 'today' | 'inputs' | 'debitDays' | 'facts' | 'boughtCents'>): number =>
  lateInstalmentCents(facts, today) + unbookedBills(inputs.commitments, debitDays, today).reduce((sum, b) => sum + b.amountCents, 0) + boughtCents;

/**
 * Plan → Due: loadPayments' list with what is left after each row, from the balance, the savings still to be moved and what the saving plans put aside (`savings`), and the
 * daily allowance of each period.
 */
export async function loadDue(db: Db, now: Date, days = DUE_DAYS): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null; openCents: number; savings: readonly SavingAsked[] }> {
  const loaded = await loadPayments(db, now, days);
  const { today, cycle, payday, inputs, payments } = loaded;
  const q = cycleQuantities(inputs);
  const openCents = openCentsOf(loaded);
  const later = cyclesAfter(payday, cycle, addDays(today, days)).map((c) => ({ start: c.start, end: c.end, perDayCents: laterQuantities(loaded, c).perDayCents }));
  const input = dueInput({ ...loaded, openCents }, payments, q.perDayCents, later);
  return { items: dueList({ ...input, days }), cycle, q, balanceNowCents: inputs.balanceNowCents, openCents, savings: input.savings ?? [] };
}
