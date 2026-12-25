import type { Cycle } from '@/engine/cycle';

// Phone spec §12.2: every alert kind. 'valid_until' and 'decide_after' are column names in that table, not
// kinds of their own; they stay in the union (as no-op rules) so the rule record is total.
export type Severity = 'info' | 'warn' | 'critical';
export type AlertKind =
  | 'daily_allowance' | 'commitment_due' | 'commitment_risk' | 'payday_save' | 'savings_not_moved' | 'income_missing'
  | 'pace_warn' | 'over_budget' | 'budget_alert' | 'leak_summary' | 'new_recurring' | 'commitment_missing' | 'unusual_transaction'
  | 'commitment_price_rise' | 'large_transaction' | 'wish_decide' | 'weekly_review' | 'contract_expiring' | 'liability_due' | 'calendar_upcoming'
  | 'bank_session_expiring' | 'receipt_source_failing' | 'cycle_summary' | 'stale_data'
  | 'valid_until' | 'decide_after'
  // Phase 6c (§25.7): raised by the mail step as events, not by a rule over the context.
  | 'purchase_pending_stale' | 'commitment_amount_changed' | 'refund_received' | 'mail_account_expired'
  // Mail triage (spec §4.5): raised for a "Te doen" item when the mail step creates or changes it (tasks.ts).
  | 'task_urgent' | 'appointment_soon'
  // Agenda (spec 2026-10-05 §4): the alert of a typed item, or of a mail item once the owner picked one (tasks.ts)
  | 'agenda_alert'
  // Task 8b: raised by categorise when a pay-later guess falls in the check band (src/data/repos/payLater.ts).
  | 'paylater_question'
  // Jev everywhere: an answer in the ask band (0.50–0.80) asks the owner in the Inbox (src/data/repos/questions.ts).
  | 'invoice_match_question' | 'payment_method_question' | 'refund_match_question' | 'wish_match_question'
  // Household sharing (C8): raised by the settle step for a shared fixed cost of mine whose contract is over (src/data/repos/sharedCosts.ts).
  | 'share_ended' | 'share_again_question' | 'share_end_question' | 'share_twice_question'
  // Settling up (C8): money that came in and may settle up, and what the app recorded by itself (src/sharing/settleUp.ts).
  | 'settle_question' | 'settle_recorded';

export type AlertPayload = Record<string, string | number | boolean | null>;
export interface AlertDraft {
  kind: AlertKind;
  dedupeKey: string;
  severity: Severity;
  payload: AlertPayload;
  scheduleAt: string | null; // local wall-clock 'yyyy-MM-ddTHH:mm:00'; null = inbox only
  route: string | null;
  // Dedupe keys that, once stored, mean this draft says less than what was said already: it is not raised.
  supersededBy?: string[];
}

export interface AlertContext {
  now: Date;
  today: string;
  payday: number | null;
  cycle: Cycle | null;
  balanceCents: number | null;
  safeCents: number | null;
  perDayCents: number | null;
  perDayEuros: number | null;
  daysLeft: number;
  fixedRemainingCents: number;
  fixedCoveredToday: boolean;
  commitments: { id: number; label: string; amountCents: number; dueDate: string; paidThisCycle: boolean; riskShortCents: number | null }[];
  primaryIncome: { expectedDay: number; expectedCents: number; receivedThisCycle: boolean; receivedDate: string | null } | null;
  goal: { label: string; monthlyCents: number; accountId: number | null; transferredSincePaydayCents: number } | null;
  pace: { categoryKey: string; label: string; spentCents: number; limitCents: number }[];
  leaks: { label: string; totalCents: number; count: number; medianCents: number }[];
  missingCommitments: { id: number; label: string; amountCents: number; expectedDate: string }[];
  // This sync's new prices (priceRise.ts); a normal payment from windowFrom on takes the rise back (settle.ts).
  priceRises: { commitmentId: number; label: string; fromCents: number; toCents: number; transactionId: number; windowFrom: string; windowTo: string }[];
  // beyondCost: linked to a fixed cost but above 3 times its full amount, so another purchase.
  newTransactions: { id: number; label: string; amountCents: number; merchantMedianCents: number | null; commitmentId: number | null; beyondCost?: boolean }[];
  wishes: { id: number; label: string; amountCents: number; decideAfter: string; fits: boolean }[];
  contracts: { id: number; label: string; endDate: string | null; noticeDays: number; type: string | null }[];
  liabilities: { id: number; label: string; nextInstalment: { date: string; amountCents: number } | null; projectedShort: boolean }[];
  calendar: { id: number; label: string; date: string; amountCents: number }[]; // yearly fixed costs due soon
  bankSessions: { id: number; provider: string; validUntil: string; expired: boolean }[];
  // Phase 7: `since` (the last success, or 'never') keys the alert to one streak of failures.
  failingSources: { source: string; consecutiveFailures: number; since?: string }[];
  lastBankSyncAt: string | null;
  closedCycle: { start: string; end: string; incomeCents: number; spentCents: number; savedCents: number } | null;
}
