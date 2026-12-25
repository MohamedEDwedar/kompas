import { sql } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarReminders } from './agenda';
import { currentCycle, loadCycleInputs } from './engineInputs';
import { loadInstalmentFacts } from './liabilities';
import type { AgendaPayment } from '@/engine/agenda';
import { commitmentPayments, lateInstalmentCents, liabilityPayments, reminderPayments, unbookedBills } from '@/engine/agendaPayments';
import { cycleQuantities, type CycleInputs, type CycleQuantities } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';
import type { LiabilityFacts } from '@/engine/outstanding';
import { DUE_DAYS, dueList, laterPerDayCents, type DueItem } from '@/engine/due';
import { paidWindowDays } from '@/engine/paidWindow';
import { addDays, amsterdamDay, amsterdamWindow } from '@/lib/dateMath';

/** A thing marked bought and not seen on the bank comes off the money for this many days, also when payday starts a new period in between (C-18). */
const BOUGHT_DAYS = 14;

/**
 * What the bank has and has not seen. `debitDays`: the booking days of each fixed cost's linked debits that can pay a day from 14 days ago on (a bill that
 * passed and is still open, and everything ahead). `boughtCents`: the things marked bought whose debit is not in, of this period and of the last BOUGHT_DAYS.
 */
async function linkedDebits(db: Db, today: string, cycle: Cycle): Promise<{ debitDays: Map<number, string[]>; boughtCents: number }> {
  const since = addDays(today, -BOUGHT_DAYS);
  const rows = await db.values<[id: number | null, day: string | null, boughtCents: number | null]>(sql`
    select commitment_id, booking_date, null from transactions where commitment_id is not null and booking_date >= ${addDays(today, -2 * paidWindowDays('yearly'))} and amount_cents < 0
    union all select null, null, sum(amount_cents) from wishlist where status = 'bought' and transaction_id is null and decided_at >= ${amsterdamWindow(cycle.start < since ? cycle.start : since, today).from}`);
  const debitDays = new Map<number, string[]>();
  let boughtCents = 0;
  for (const [id, day, cents] of rows) {
    if (id == null || day == null) { boughtCents += Number(cents ?? 0); continue; }
    const have = debitDays.get(id);
    if (have) have.push(day);
    else debitDays.set(id, [day]);
  }
  return { debitDays, boughtCents };
}

/**
 * The coming payments of `days` from `now`, the one source of the Agenda and of Plan → Due, so the two show the same ones.
 * The fixed costs are the cycle engine's own inputs: a shared one shows your share. A day a debit has paid already is left out.
 */
export async function loadPayments(db: Db, now: Date, days: number): Promise<{ today: string; cycle: Cycle; payday: number | null; salaryDates: string[]; inputs: CycleInputs; debitDays: Map<number, string[]>; boughtCents: number; facts: LiabilityFacts[]; payments: AgendaPayment[] }> {
  const today = amsterdamDay(now);
  const to = addDays(today, days);
  const { cycle, payday, salaryDates } = await currentCycle(db, now);
  const [inputs, facts, reminders, { debitDays, boughtCents }] = await Promise.all([loadCycleInputs(db, cycle), loadInstalmentFacts(db), calendarReminders(db), linkedDebits(db, today, cycle)]);
  const payments = [
    ...commitmentPayments({ commitments: inputs.commitments, paidIds: new Set(inputs.paidCommitmentIds), debitDays, cycle, today, to }),
    ...liabilityPayments(facts, today, to),
    ...reminderPayments(reminders, today, to),
  ];
  return { today, cycle, payday, salaryDates, inputs, debitDays, boughtCents, facts, payments };
}

/**
 * What the balance of today holds that is not free, for Due and for "Can I afford it?" alike. `openCents`, gone but still in it: bills just past with
 * no debit yet, the pay-later parts past their day that their order still holds open, and the things marked bought whose debit is not in (P-11,
 * C-18). `received`: the main salary, up to 3 days early, when the period starts on its real date: it is in the balance, so its payday adds nothing.
 */
export function moneyNow({ today, cycle, salaryDates, inputs, debitDays, boughtCents, facts }: Omit<Awaited<ReturnType<typeof loadPayments>>, 'payday' | 'payments'>): { openCents: number; received?: { incomeId: number; until: string } } {
  const main = salaryDates.includes(cycle.start) ? inputs.incomes.find((i) => i.isPrimary) : undefined;
  return {
    openCents: lateInstalmentCents(facts, today) + unbookedBills(inputs.commitments, debitDays, today).reduce((sum, b) => sum + b.amountCents, 0) + boughtCents,
    received: main && { incomeId: main.id, until: addDays(cycle.start, 3) },
  };
}

/** Plan → Due: loadPayments' list with what is left after each row, from the balance and the period's daily allowance. */
export async function loadDue(db: Db, now: Date, days = DUE_DAYS): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null; openCents: number }> {
  const loaded = await loadPayments(db, now, days);
  const { today, cycle, inputs, payments } = loaded;
  const q = cycleQuantities(inputs);
  const { openCents, received } = moneyNow(loaded);
  const items = dueList({
    payments, today, days, incomes: inputs.incomes, balanceNowCents: inputs.balanceNowCents, perDayCents: q.perDayCents, openCents,
    periodEnd: cycle.end,
    nextPerDayCents: laterPerDayCents(q, inputs.incomes, cycle), received,
  });
  return { items, cycle, q, balanceNowCents: inputs.balanceNowCents, openCents };
}
