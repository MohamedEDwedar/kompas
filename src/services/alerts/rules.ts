// Phase 6a Task 2 (phone spec §12.2): one pure function per alert kind over the AlertContext. dedupeKey carries
// the subject and its date or cycle, so a condition that persists raises its alert once per subject and period.
import type { AlertContext, AlertDraft, AlertKind } from './types';
import { addDays, daysBetween } from '@/lib/dateMath';
import { priceRiseKey } from './priceRise';

export const at = (d: string, hhmm: string) => `${d}T${hhmm}:00`;
const draft = (p: Partial<AlertDraft> & Pick<AlertDraft, 'kind' | 'dedupeKey'>): AlertDraft => ({ severity: 'info', payload: {}, scheduleAt: null, route: null, ...p });

export type Rule = (c: AlertContext) => AlertDraft[];

const BUDGET_STEPS = [100, 95, 80] as const; // highest first

export const rules: Record<AlertKind, Rule> = {
  daily_allowance: (c) => {
    if (c.payday === null || c.safeCents === null || c.safeCents < 0 || c.perDayEuros === null) return [];
    return Array.from({ length: 7 }, (_, i) => addDays(c.today, i + 1)).filter((d) => d <= (c.cycle?.end ?? d)).map((d) => draft({
      kind: 'daily_allowance', dedupeKey: `daily_allowance:${d}`, scheduleAt: at(d, '07:30'), route: '/',
      payload: { perDayEuros: c.perDayEuros!, daysLeft: daysBetween(d, c.cycle!.nextPayday), fixedCovered: c.fixedCoveredToday },
    }));
  },
  commitment_due: (c) => c.commitments.filter((k) => !k.paidThisCycle && daysBetween(c.today, k.dueDate) >= 0 && daysBetween(c.today, k.dueDate) <= 3).map((k) => draft({
    kind: 'commitment_due', dedupeKey: `commitment_due:${k.id}:${k.dueDate}`, scheduleAt: at(addDays(k.dueDate, -2) < c.today ? c.today : addDays(k.dueDate, -2), '19:00'), route: `/plan/fixed/${k.id}`,
    payload: { label: k.label, amountCents: k.amountCents, dueDate: k.dueDate, balanceAfterCents: (c.balanceCents ?? 0) - c.fixedRemainingCents },
  })),
  commitment_risk: (c) => c.commitments.filter((k) => !k.paidThisCycle && k.riskShortCents && k.riskShortCents > 0 && daysBetween(c.today, k.dueDate) <= 7).map((k) => draft({
    kind: 'commitment_risk', severity: 'critical', dedupeKey: `commitment_risk:${k.id}:${k.dueDate}`, scheduleAt: at(c.today, '07:30'), route: `/plan/fixed/${k.id}`,
    payload: { label: k.label, dueDate: k.dueDate, shortCents: k.riskShortCents! },
  })),
  payday_save: (c) => {
    if (!c.goal || !c.cycle) return [];
    const d = daysBetween(c.today, c.cycle.nextPayday);
    return d >= 0 && d <= 7 ? [draft({ kind: 'payday_save', dedupeKey: `payday_save:${c.cycle.nextPayday}`, scheduleAt: at(c.cycle.nextPayday, '08:00'), route: '/plan/savings', payload: { saveCents: c.goal.monthlyCents, goal: c.goal.label } })] : [];
  },
  savings_not_moved: (c) => (c.goal && c.cycle && daysBetween(c.cycle.start, c.today) >= 3 && c.goal.transferredSincePaydayCents < c.goal.monthlyCents)
    ? [draft({ kind: 'savings_not_moved', severity: 'warn', dedupeKey: `savings_not_moved:${c.cycle.start}`, route: '/plan/savings', payload: { saveCents: c.goal.monthlyCents, goal: c.goal.label, since: c.cycle.start } })] : [],
  income_missing: (c) => (c.primaryIncome && c.cycle && !c.primaryIncome.receivedThisCycle && daysBetween(c.cycle.start, c.today) >= 2)
    ? [draft({ kind: 'income_missing', severity: 'critical', dedupeKey: `income_missing:${c.cycle.start}`, route: '/plan/income', payload: { expectedCents: c.primaryIncome.expectedCents, expectedDay: c.primaryIncome.expectedDay } })] : [],
  // Retired (C10): budget_alert's 80/95/100 replace "ahead of pace" and "over budget"; stored rows still read.
  pace_warn: () => [],
  over_budget: () => [],
  // The highest threshold crossed, once per category, period and limit (a corrected budget speaks again). A higher one already
  // said keeps a lower one quiet (a refund from 101 back to 85 percent is not news). `before`: the key without the limit, stored
  // by versions until C10's end; it stands for the rest of its period.
  budget_alert: (c) => (!c.cycle ? [] : c.pace.flatMap((p) => {
    const i = p.limitCents > 0 ? BUDGET_STEPS.findIndex((s) => p.spentCents * 100 >= p.limitCents * s) : -1;
    if (i < 0) return [];
    const percent = BUDGET_STEPS[i];
    const before = (t: number) => `budget_alert:${p.categoryKey}:${c.cycle!.start}:${t}`;
    const key = (t: number) => `budget_alert:${p.categoryKey}:${c.cycle!.start}:${p.limitCents}:${t}`;
    return [draft({
      kind: 'budget_alert', dedupeKey: key(percent), supersededBy: [...BUDGET_STEPS.slice(0, i).map(key), ...BUDGET_STEPS.slice(0, i + 1).map(before)], severity: percent === 100 ? 'warn' : 'info',
      route: `/money/category/${p.categoryKey}`, payload: { label: p.label, spentCents: p.spentCents, limitCents: p.limitCents, percent },
    })];
  })),
  leak_summary: (c) => {
    const top = c.leaks[0];
    return top && top.totalCents > 7500 && c.cycle && c.cycle.elapsed >= Math.floor(c.cycle.days / 2) ? [draft({ kind: 'leak_summary', dedupeKey: `leak_summary:${c.cycle.start}`, route: '/money/changed?period=current', payload: { label: top.label, totalCents: top.totalCents, count: top.count, medianCents: top.medianCents } })] : [];
  },
  commitment_missing: (c) => c.missingCommitments.map((k) => draft({ kind: 'commitment_missing', dedupeKey: `commitment_missing:${k.id}:${k.expectedDate}`, route: `/plan/fixed/${k.id}`, payload: { commitmentId: k.id, label: k.label, amountCents: k.amountCents, expectedDate: k.expectedDate, pair: `missing:${k.id}:${k.expectedDate}` } })),
  commitment_price_rise: (c) => c.priceRises.map((r) => draft({ kind: 'commitment_price_rise', severity: 'warn', dedupeKey: priceRiseKey(r.commitmentId, r.toCents), route: `/plan/fixed/${r.commitmentId}`, payload: { commitmentId: r.commitmentId, label: r.label, fromCents: r.fromCents, toCents: r.toCents, windowFrom: r.windowFrom, windowTo: r.windowTo } })),
  // A debit that raised a price rise is explained by that row.
  unusual_transaction: (c) => c.newTransactions.filter((t) => !c.priceRises.some((r) => r.transactionId === t.id) && t.amountCents < -5000 && t.merchantMedianCents !== null && -t.amountCents > 2 * t.merchantMedianCents).map((t) => draft({ kind: 'unusual_transaction', dedupeKey: `unusual_transaction:${t.id}`, route: `/money/transactions/${t.id}`, payload: { label: t.label, amountCents: t.amountCents, medianCents: t.merchantMedianCents! } })),
  large_transaction: (c) => c.newTransactions.filter((t) => t.amountCents < -25000 && (t.commitmentId === null || t.beyondCost)).map((t) => draft({ kind: 'large_transaction', dedupeKey: `large_transaction:${t.id}`, route: `/money/transactions/${t.id}`, payload: { label: t.label, amountCents: t.amountCents } })),
  wish_decide: (c) => c.wishes.filter((w) => daysBetween(c.today, w.decideAfter) >= 0).map((w) => draft({ kind: 'wish_decide', dedupeKey: `wish_decide:${w.id}:${w.decideAfter}`, scheduleAt: at(w.decideAfter, '18:00'), route: '/plan/wishlist', payload: { label: w.label, amountCents: w.amountCents, fits: w.fits, perDayEuros: c.perDayEuros ?? 0 } })),
  weekly_review: () => [], // kept so Record<AlertKind, Rule> is total and stored rows of this kind still read; C9's look-ahead replaces it
  contract_expiring: (c) => c.contracts.flatMap((k) => {
    if (!k.endDate) return [];
    const deadline = addDays(k.endDate, -k.noticeDays);
    return [addDays(deadline, -14), deadline].filter((d) => d >= c.today).map((d) => draft({ kind: 'contract_expiring', severity: 'warn', dedupeKey: `contract_expiring:${k.id}:${d}`, scheduleAt: at(d, '09:00'), route: `/plan/fixed/${k.id}`, payload: { label: k.label, endDate: k.endDate!, deadline, kind: k.type ?? 'other' } }));
  }),
  liability_due: (c) => c.liabilities.filter((l) => l.nextInstalment && l.projectedShort && daysBetween(c.today, l.nextInstalment.date) <= 3 && daysBetween(c.today, l.nextInstalment.date) >= 0).map((l) => draft({ kind: 'liability_due', severity: 'critical', dedupeKey: `liability_due:${l.id}:${l.nextInstalment!.date}`, scheduleAt: at(l.nextInstalment!.date, '07:30'), route: '/plan/outstanding', payload: { label: l.label, amountCents: l.nextInstalment!.amountCents, date: l.nextInstalment!.date } })),
  // `c`: a fixed cost's id; keys without it are of the calendar events of versions before C6.
  calendar_upcoming: (c) => c.calendar.filter((e) => daysBetween(c.today, e.date) <= 30 && daysBetween(c.today, e.date) >= 0).map((e) => draft({ kind: 'calendar_upcoming', dedupeKey: `calendar_upcoming:c${e.id}:${e.date}`, route: `/plan/fixed/${e.id}`, payload: { label: e.label, amountCents: e.amountCents, date: e.date, days: daysBetween(c.today, e.date) } })),
  bank_session_expiring: (c) => c.bankSessions.flatMap((s) => {
    const d = daysBetween(c.today, s.validUntil);
    // The key names the consent by its end date: a renewed connection has a new one. A connection the bank already refused (401, Phase 5) is expired whatever its date says.
    const step = s.expired || d < 0 ? 0 : d <= 3 ? 3 : d <= 14 ? 14 : null;
    if (step === null) return [];
    return [draft({ kind: 'bank_session_expiring', severity: step === 14 ? 'warn' : 'critical', dedupeKey: `bank_session_expiring:${s.id}:${s.validUntil}:${step}`, scheduleAt: at(c.today, '09:00'), route: `/settings/sources/banks/${s.id}`, payload: { provider: s.provider, days: Math.max(d, 0), expired: step === 0 } })];
  }),
  receipt_source_failing: (c) => c.failingSources.filter((s) => s.consecutiveFailures >= 3).map((s) => draft({ kind: 'receipt_source_failing', severity: 'warn', dedupeKey: `receipt_source_failing:${s.source}:${s.since ?? ''}`, route: '/settings/sources/shops', payload: { source: s.source } })),
  cycle_summary: (c) => c.closedCycle ? [draft({ kind: 'cycle_summary', dedupeKey: `cycle_summary:${c.closedCycle.start}`, route: `/money/changed?period=${c.closedCycle.start}`, payload: { ...c.closedCycle } })] : [],
  stale_data: (c) => {
    if (!c.lastBankSyncAt) return [];
    const last = c.lastBankSyncAt.slice(0, 10);
    return daysBetween(last, c.today) > 3 ? [draft({ kind: 'stale_data', dedupeKey: `stale_data:${last}`, scheduleAt: at(addDays(c.today, 1), '09:00'), route: '/', payload: { days: daysBetween(last, c.today) } })] : [];
  },
  // Auto-record: detection records a fixed cost or income in the plan and raises this quiet line itself (planWrite.ts upsertCandidates).
  new_recurring: () => [],
  valid_until: () => [],   // column of bank_sessions, not a rule; kept so Record<AlertKind, Rule> is total
  decide_after: () => [],  // column of wishlist, same
  // Phase 6c: the mail step raises these itself (a refund, an invoice, a purchase the bank never showed, an
  // expired mailbox are events); kept here so the record stays total.
  purchase_pending_stale: () => [],
  commitment_amount_changed: () => [],
  refund_received: () => [],
  mail_account_expired: () => [],
  // Mail triage: raised per task by src/services/alerts/tasks.ts when the mail step saves one.
  task_urgent: () => [],
  appointment_soon: () => [],
  agenda_alert: () => [],
  // Task 8b: raised by categorise (src/data/repos/payLater.ts) for a pay-later guess in the check band.
  paylater_question: () => [],
  // Jev everywhere: raised by the mail step (match.ts) for an invoice tied to a fixed cost in the ask band.
  invoice_match_question: () => [],
  // Jev everywhere M3–M5: raised by the mail step (methodCheck.ts, match.ts) and matchWishes in the ask band.
  payment_method_question: () => [],
  refund_match_question: () => [],
  wish_match_question: () => [],
  // Household sharing: raised by the settle step (src/data/repos/sharedCosts.ts).
  share_ended: () => [],
  share_again_question: () => [],
  share_end_question: () => [],
  share_twice_question: () => [],
  // Settling up with a member: raised by the same step (src/sharing/settleUp.ts).
  settle_question: () => [],
  settle_recorded: () => [],
};

export function runRules(c: AlertContext): AlertDraft[] {
  return (Object.keys(rules) as AlertKind[]).flatMap((k) => rules[k](c));
}
