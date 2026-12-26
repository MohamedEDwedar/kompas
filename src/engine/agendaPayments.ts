import { addDays, daysBetween, monthlyOn } from '@/lib/dateMath';
import type { AgendaPayment } from './agenda';
import { dueDates, type CommitmentRow } from './budget';
import type { Cycle } from './cycle';
import { DEFAULT_NOTICE_DAYS, noticeDeadline } from './fixedContract';
import { occurrencesBetween } from './occurrence';
import { instalmentsDue, type LiabilityFacts } from './outstanding';
import { debitPays, paidWindowDays } from './paidWindow';

// The payment-shaped Agenda rows (spec §4): fixed costs due, contract notice dates, outstanding instalments, calendar
// reminders. Pure. Plan → Due lists the same rows (due.ts).
// A negative commitment id is a shared line's synthetic id (applyShares): its row opens /plan/shared, not /plan/fixed/<id>.

/**
 * A fixed cost's coming days and contract notice date. A day is paid, and left out, by a linked debit near it (debitDays). A partner's
 * line (negative id) has no debit: the period's settlements pay its bills of the period, the first one first (paidIds has it once for each, CycleInputs).
 */
export function commitmentPayments(i: {
  commitments: CommitmentRow[]; paidIds: Iterable<number>; debitDays?: ReadonlyMap<number, readonly string[]>; cycle: { start: string; end: string }; today: string; to: string;
}): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  const paidIds = [...i.paidIds];
  for (const c of i.commitments) {
    const settled = c.id < 0 ? dueDates(c, i.cycle).slice(0, paidIds.filter((id) => id === c.id).length) : [];
    for (const day of occurrencesBetween(c, i.today, i.to)) { // inside the contract's dates
      const paid = c.id < 0
        ? settled.includes(day)
        : !!i.debitDays?.get(c.id)?.some((d) => debitPays(d, day, c.cadence));
      if (paid) continue;
      // An amount of 0 is one that is not known: the row shows none.
      out.push({ key: `pay:fixed_cost:${c.id}:${day}`, source: 'fixed_cost', label: c.label, amountCents: c.amountCents || null, day, target: { type: 'commitment', id: c.id }, category: c.categoryKey, certain: c.certain !== false });
    }
    if (c.endDate) {
      const day = noticeDeadline(c.endDate, c.noticeDays ?? DEFAULT_NOTICE_DAYS);
      if (day >= i.today && day <= i.to) out.push({ key: `pay:contract_notice:${c.id}:${day}`, source: 'contract_notice', label: c.label, amountCents: null, day, target: { type: 'commitment', id: c.id }, category: c.categoryKey, certain: true });
    }
  }
  return out;
}

interface OpenBill { id: number; amountCents: number; due: string }
// The days of a cost from `since` to yesterday that no linked debit pays.
const openSince = (c: CommitmentRow, debitDays: ReadonlyMap<number, readonly string[]>, since: string, today: string): OpenBill[] =>
  occurrencesBetween(c, since, addDays(today, -1)).filter((due) => !debitDays.get(c.id)?.some((d) => debitPays(d, due, c.cadence))).map((due) => ({ id: c.id, amountCents: c.amountCents, due }));

/**
 * Bills just past with no debit yet, of the costs the bank can match: they are still in the balance. Past their window the app asks about them
 * instead (the alerts go by the same days).
 */
export const unbookedBills = (commitments: readonly CommitmentRow[], debitDays: ReadonlyMap<number, readonly string[]>, today: string): OpenBill[] =>
  commitments.flatMap((c) => (c.matchable ? openSince(c, debitDays, addDays(today, -paidWindowDays(c.cadence)), today) : []));

/**
 * The same of the costs that the bank cannot match, typed by hand: nobody can say that they are paid. Due leaves them out, "Can I afford it?" is stricter
 * and takes them off from `since` on (C-12). An estimate is no bill, and a partner's line is paid by a settle-up. Nothing ties a debit to such a cost, so `paid`
 * says whether there is one near its day (C-34). `othersOf`: what of a shared cost is not in its row, for the bank took it whole.
 */
export const unseenBills = (commitments: readonly CommitmentRow[], debitDays: ReadonlyMap<number, readonly string[]>, paid: Paid, since: string, today: string, othersOf: (id: number) => number): OpenBill[] =>
  commitments.flatMap((c) => (c.id > 0 && !c.matchable && !c.estimate && c.amountCents > 0 ? openSince(c, debitDays, since, today) : [])
    .filter((b) => !paid(c.amountCents + othersOf(c.id), (day) => debitPays(day, b.due, c.cadence))));

/** Whether a debit that belongs to nothing has paid this: one of about the amount (2 %, as the detector) on a day that fits. Each pays one thing. */
export type Paid = (cents: number, fits: (day: string) => boolean) => boolean;
export function paidBy(loose: readonly LooseDebit[]): Paid {
  const free = [...loose];
  return (cents, fits) => {
    const i = free.findIndex((d) => fits(d.day) && Math.abs(d.cents - cents) * 50 <= cents);
    if (i >= 0) free.splice(i, 1);
    return i >= 0;
  };
}
/** A debit that is tied to no fixed cost. */
export interface LooseDebit { day: string; cents: number }

const WINDOW_DAYS = 28; // shorter than any month, so a due day falls once per window

type Order = NonNullable<LiabilityFacts['orders']>[number];

/**
 * One order's parts by day, each with what of it is still open: what was paid of the order (its amount less its remainder) comes off
 * its earliest parts, and an order with no remainder has nothing open, whatever its table adds up to (costs, a lowered amount). It
 * goes by the order's own remainder, never the provider's balance, which a typed figure or an older payment can bring to 0.
 */
function openParts(o: Order): Order['parts'] {
  const parts = [...o.parts].sort((a, b) => a.due.localeCompare(b.due));
  let paid = o.remainingCents > 0 ? Math.max(0, o.amountCents - o.remainingCents) : Infinity;
  return parts.map((p) => {
    const cut = Math.min(paid, p.amountCents);
    paid -= cut;
    return { ...p, amountCents: p.amountCents - cut };
  });
}

/** The table Due and the Agenda list from. A paid part stays in it at 0: an emptied table would bring the learned instalment back. */
const stillOwed = (l: LiabilityFacts): LiabilityFacts => (l.orders && l.schedule.length ? { ...l, schedule: l.orders.flatMap(openParts) } : l);

/** Whether the newest debit of a debt without a table paid the instalment of `day`: it lies near it, as for a monthly fixed cost (C6, M-4). */
const paidNear = (l: LiabilityFacts, day: string): boolean => !!l.lastPaid && debitPays(l.lastPaid, day, 'monthly');
/** The last day such an instalment fell due before today, when it is not longer ago than a debit can be late. */
function lastDue(dueDay: number, today: string): string | null {
  const [y, m] = today.split('-').map(Number);
  const day = [monthlyOn(y, m, dueDay), monthlyOn(y, m - 1, dueDay)].find((d) => d < today)!;
  return daysBetween(day, today) <= paidWindowDays('monthly') ? day : null;
}

/**
 * The parts whose day has passed and that their order still holds open, and the instalment of a debt without orders that is late: they are still in the balance. Only a debt
 * that the bank showed a debit of: else nobody knows. Per provider at most what it is known to be owed, so a balance the owner types (0: all paid elsewhere) ends them.
 */
export function lateInstalmentCents(ls: readonly LiabilityFacts[], today: string): number {
  return ls.reduce((total, l) => {
    const due = l.schedule.length || !l.lastPaid || l.dueDay == null ? null : lastDue(l.dueDay, today);
    const late = (due && !paidNear(l, due) ? l.instalmentCents ?? 0 : 0) + (l.orders ?? []).flatMap(openParts).reduce((sum, p) => (p.due < today ? sum + p.amountCents : sum), 0);
    return total + (l.balanceKnown ? Math.min(late, Math.max(0, l.balanceCents)) : late);
  }, 0);
}

/**
 * Outstanding instalments from today to `to`: `instalmentsDue` (purchase tables; the learned instalment on its due day) read window by
 * window, a shared day summed per liability. A learned instalment with a known balance stops once the balance is used up, and the one that a debit near it has paid is left out.
 */
export function liabilityPayments(ls: LiabilityFacts[], today: string, to: string): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  const owed = ls.map(stillOwed);
  const left = new Map(ls.filter((l) => l.balanceKnown && !l.schedule.length).map((l) => [l.id, l.balanceCents]));
  const label = new Map(ls.map((l) => [l.id, l.label]));
  const tabled = new Set(ls.filter((l) => l.schedule.length).map((l) => l.id));
  const learned = new Map(ls.filter((l) => !l.schedule.length).map((l) => [l.id, l]));
  for (let start = today; start <= to; start = addDays(start, WINDOW_DAYS)) {
    const end = addDays(start, WINDOW_DAYS - 1);
    const win: Cycle = { start, end: end < to ? end : to, days: WINDOW_DAYS, elapsed: 1, left: WINDOW_DAYS, nextPayday: addDays(end, 1) };
    const byDay = new Map<string, AgendaPayment>();
    for (const d of instalmentsDue(owed, win)) {
      const debt = learned.get(d.liabilityId);
      if (debt && paidNear(debt, d.date)) continue;
      let cents = d.amountCents;
      if (left.has(d.liabilityId)) { cents = Math.min(cents, left.get(d.liabilityId)!); left.set(d.liabilityId, left.get(d.liabilityId)! - cents); }
      if (cents <= 0) continue;
      const key = `pay:outstanding:${d.liabilityId}:${d.date}`;
      const have = byDay.get(key);
      if (have) have.amountCents = (have.amountCents ?? 0) + cents;
      else byDay.set(key, { key, source: 'outstanding', label: label.get(d.liabilityId) ?? d.label, amountCents: cents, day: d.date, target: { type: 'liability', id: d.liabilityId }, certain: tabled.has(d.liabilityId) });
    }
    out.push(...byDay.values());
  }
  return out;
}

/** The facts as they will be on `day`, when all that falls due from today on is paid: a learned instalment ends with its balance, and the last one is what is left. */
export const owedOn = (ls: LiabilityFacts[], today: string, day: string): LiabilityFacts[] => ls.map((l) => {
  if (!l.balanceKnown || l.schedule.length || l.instalmentCents == null) return l;
  const balanceCents = l.balanceCents - liabilityPayments([l], today, addDays(day, -1)).reduce((sum, p) => sum + (p.amountCents ?? 0), 0);
  return { ...l, balanceCents, instalmentCents: Math.min(l.instalmentCents, balanceCents) };
});

export interface ReminderEvent { id: number; label: string; month: number; day: number | null; typicalAmountCents: number | null }

/** The calendar's cost and admin reminders by date, then label: this year's and the next. The yearly costs themselves are fixed costs. */
export function reminderPayments(events: ReminderEvent[], today: string, to: string): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  const year = Number(today.slice(0, 4));
  for (const e of events) {
    for (const yr of [year, year + 1]) {
      const day = monthlyOn(yr, e.month, e.day ?? 1);
      if (day >= today && day <= to) out.push({ key: `pay:yearly_cost:e${e.id}:${day}`, source: 'yearly_cost', label: e.label, amountCents: e.typicalAmountCents, day, target: { type: 'calendar', id: e.id } });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.label.localeCompare(b.label));
}
