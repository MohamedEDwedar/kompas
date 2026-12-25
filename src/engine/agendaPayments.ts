import { addDays, monthlyOn } from '@/lib/dateMath';
import type { AgendaPayment } from './agenda';
import type { CommitmentRow } from './budget';
import type { Cycle } from './cycle';
import { DEFAULT_NOTICE_DAYS, noticeDeadline } from './fixedContract';
import { occurrencesBetween } from './occurrence';
import { instalmentsDue, type LiabilityFacts } from './outstanding';

// The payment-shaped Agenda rows (spec §4): fixed costs due, contract notice dates, outstanding instalments, calendar
// reminders. Pure. Plan → Due lists the same rows (due.ts).
// A negative commitment id is a shared line's synthetic id (applyShares): its row opens /plan/shared, not /plan/fixed/<id>.

export function commitmentPayments(i: {
  commitments: CommitmentRow[]; paidIds: ReadonlySet<number>; debitDays?: ReadonlyMap<number, readonly string[]>; cycle: { start: string; end: string }; today: string; to: string;
}): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  for (const c of i.commitments) {
    for (const day of occurrencesBetween(c, i.today, i.to)) { // inside the contract's dates
      if (i.paidIds.has(c.id) && day >= i.cycle.start && day <= i.cycle.end) continue; // already paid this period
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

const WINDOW_DAYS = 28; // shorter than any month, so a due day falls once per window

/**
 * Outstanding instalments from today to `to`: `instalmentsDue` (purchase tables; the learned instalment on its due day) read window by
 * window, a shared day summed per liability. A learned instalment with a known balance stops once the balance is used up.
 */
export function liabilityPayments(ls: LiabilityFacts[], today: string, to: string): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  const left = new Map(ls.filter((l) => l.balanceKnown && !l.schedule.length).map((l) => [l.id, l.balanceCents]));
  const label = new Map(ls.map((l) => [l.id, l.label]));
  const tabled = new Set(ls.filter((l) => l.schedule.length).map((l) => l.id));
  for (let start = today; start <= to; start = addDays(start, WINDOW_DAYS)) {
    const end = addDays(start, WINDOW_DAYS - 1);
    const win: Cycle = { start, end: end < to ? end : to, days: WINDOW_DAYS, elapsed: 1, left: WINDOW_DAYS, nextPayday: addDays(end, 1) };
    const byDay = new Map<string, AgendaPayment>();
    for (const d of instalmentsDue(ls, win)) {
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
