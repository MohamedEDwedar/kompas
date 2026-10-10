import { inboxFilterOf, PAYMENT_KINDS, QUESTION_KINDS } from '../useInbox';

test('questions are the five question kinds', () => {
  for (const k of ['paylater_question', 'payment_method_question', 'invoice_match_question', 'refund_match_question', 'wish_match_question']) expect(inboxFilterOf({ kind: k })).toBe('questions');
  expect(QUESTION_KINDS.size).toBe(5);
});
test('payments are the nine money-due kinds plus the outstanding receipt', () => {
  for (const k of ['commitment_due', 'commitment_risk', 'commitment_missing', 'liability_due', 'calendar_upcoming', 'contract_expiring', 'income_missing', 'payday_save', 'savings_not_moved', 'purchase_unmatched']) expect(inboxFilterOf({ kind: k })).toBe('payments');
  expect(PAYMENT_KINDS.size).toBe(10);
});
test('the demo fixture payment rows are payments too', () => {
  for (const k of ['contract_ending', 'savings_missing', 'provision_shortfall', 'commitment_paid']) expect(inboxFilterOf({ kind: k })).toBe('payments');
  for (const k of ['new_recurring', 'commitment_changed', 'refund_matched', 'daily_balance', 'spending_pattern', 'bank_session_renewed']) expect(inboxFilterOf({ kind: k })).toBe('recorded');
});
test('everything else is Recorded, task alerts included', () => {
  for (const k of ['new_recurring', 'refund_received', 'cycle_summary', 'leak_summary', 'daily_allowance', 'pace_warn', 'over_budget', 'stale_data', 'bank_session_expiring', 'mail_account_expired', 'receipt_source_failing', 'task_urgent', 'appointment_soon', 'weekly_review', 'unusual_transaction', 'large_transaction', 'wish_decide', 'commitment_amount_changed', 'purchase_pending_stale']) expect(inboxFilterOf({ kind: k })).toBe('recorded');
});
