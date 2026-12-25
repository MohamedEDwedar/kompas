import { inboxFilterOf, PAYMENT_KINDS, QUESTION_KINDS } from '../useInbox';

test('questions are the eleven question kinds, the missing payment, the price rise, the three about a shared cost and the one about money that came in among them', () => {
  for (const k of ['paylater_question', 'payment_method_question', 'invoice_match_question', 'refund_match_question', 'wish_match_question', 'commitment_missing', 'commitment_price_rise', 'share_again_question', 'share_end_question', 'share_twice_question', 'settle_question']) expect(inboxFilterOf({ kind: k })).toBe('questions');
  expect(QUESTION_KINDS.size).toBe(11);
  for (const k of ['share_ended', 'settle_recorded']) expect(inboxFilterOf({ kind: k })).toBe('recorded');
});
test('payments are the eight money-due kinds, the outstanding receipt (liability_due) among them', () => {
  for (const k of ['commitment_due', 'commitment_risk', 'liability_due', 'calendar_upcoming', 'contract_expiring', 'income_missing', 'payday_save', 'savings_not_moved']) expect(inboxFilterOf({ kind: k })).toBe('payments');
  expect(PAYMENT_KINDS.size).toBe(8);
});
test('the demo fixture rows use real kinds and keep the frame filters', () => {
  for (const k of ['contract_expiring', 'savings_not_moved', 'commitment_risk', 'commitment_due', 'liability_due']) expect(inboxFilterOf({ kind: k })).toBe('payments');
  for (const k of ['new_recurring', 'commitment_amount_changed', 'refund_received', 'daily_allowance', 'leak_summary', 'bank_session_expiring']) expect(inboxFilterOf({ kind: k })).toBe('recorded');
});
test('everything else is Recorded, task alerts included', () => {
  for (const k of ['new_recurring', 'refund_received', 'cycle_summary', 'leak_summary', 'daily_allowance', 'pace_warn', 'over_budget', 'budget_alert', 'stale_data', 'bank_session_expiring', 'mail_account_expired', 'receipt_source_failing', 'task_urgent', 'appointment_soon', 'weekly_review', 'unusual_transaction', 'large_transaction', 'wish_decide', 'commitment_amount_changed', 'purchase_pending_stale']) expect(inboxFilterOf({ kind: k })).toBe('recorded');
});
