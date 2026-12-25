import { addDays, monthlyOn } from '@/lib/dateMath';
import type { AgendaPayment } from './agenda';
import type { CommitmentRow } from './budget';
import type { Cycle } from './cycle';
import { DEFAULT_NOTICE_DAYS, noticeDeadline } from './fixedContract';
import { occurrencesBetween } from './occurrence';
import { instalmentsDue, type LiabilityFacts } from './outstanding';

// The payment-shaped Agenda rows (spec §4): fixed costs due, contract notice dates, outstanding instalments, yearly costs. Pure.
// A negative commitment id is a shared line's synthetic id (applyShares): its row opens /plan/shared, not /plan/fixed/<id>.

export function commitmentPayments(i: {
  commitments: CommitmentRow[]; contracts?: Map<number, { endDate: string | null; noticeDays: number | null }>; paidIds: ReadonlySet<number>;
  cycle: { start: string; end: string }; today: string; to: string;
}): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  for (const c of i.commitments) {
    const contract = i.contracts?.get(c.id);
    for (const day of occurrencesBetween(c, i.today, i.to)) {
      if (contract?.endDate && day > contract.endDate) break; // a fixed cost past its contract end is not predicted
      if (i.paidIds.has(c.id) && day >= i.cycle.start && day <= i.cycle.end) continue; // already paid this period
      out.push({ key: `pay:fixed_cost:${c.id}:${day}`, source: 'fixed_cost', label: c.label, amountCents: c.amountCents, day, target: { type: 'commitment', id: c.id }, category: c.categoryKey });
    }
    if (contract?.endDate) {
      const day = noticeDeadline(contract.endDate, contract.noticeDays ?? DEFAULT_NOTICE_DAYS);
      if (day >= i.today && day <= i.to) out.push({ key: `pay:contract_notice:${c.id}:${day}`, source: 'contract_notice', label: c.label, amountCents: null, day, target: { type: 'commitment', id: c.id }, category: c.categoryKey });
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
      else byDay.set(key, { key, source: 'outstanding', label: label.get(d.liabilityId) ?? d.label, amountCents: cents, day: d.date, target: { type: 'liability', id: d.liabilityId } });
    }
    out.push(...byDay.values());
  }
  return out;
}

export interface YearlyInput {
  provisions: { id: number; label: string; nextDue: string | null; annualAmountCents: number }[];
  events: { id: number; label: string; month: number; day: number | null; typicalAmountCents: number | null }[];
}

export type ReminderEvent = YearlyInput['events'][number];
export function reminderPayments(_events: ReminderEvent[], _today: string, _to: string): AgendaPayment[] {
  return [];
}

/** Yearly costs by date, then label: provisions by their next due date, calendar events by month (the repo leaves out those linked to a provision). */
export function yearlyPayments(y: YearlyInput, today: string, to: string): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  for (const p of y.provisions) {
    if (p.nextDue && p.nextDue >= today && p.nextDue <= to) out.push({ key: `pay:yearly_cost:p${p.id}:${p.nextDue}`, source: 'yearly_cost', label: p.label, amountCents: p.annualAmountCents, day: p.nextDue, target: { type: 'provision', id: p.id } });
  }
  const year = Number(today.slice(0, 4));
  for (const e of y.events) {
    for (const yr of [year, year + 1]) {
      const day = monthlyOn(yr, e.month, e.day ?? 1);
      if (day >= today && day <= to) out.push({ key: `pay:yearly_cost:e${e.id}:${day}`, source: 'yearly_cost', label: e.label, amountCents: e.typicalAmountCents, day, target: { type: 'calendar', id: e.id } });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.label.localeCompare(b.label));
}
