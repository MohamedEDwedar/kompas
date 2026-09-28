import type { Db } from '@/data/db';
import { openQuestion } from '@/data/repos/questions';
import { answerPayLater } from '@/data/repos/rules';
import { answerInvoiceQuestion, answerRefundQuestion } from '@/integrations/mail/match';
import { answerPaymentMethodQuestion } from '@/integrations/mail/methodCheck';
import { answerWishQuestion } from '@/services/sync/steps/matchWishes';
import type { AlertKind } from './types';

// The Inbox's question rows (Task 8b and Jev everywhere) answer in the row itself: `yes` is the answer the pressed
// button gives (Yes; "Pay later" for the payment-method question). Each kind carries out its own answer and marks the
// row read; an answered row, or another kind's id, does nothing.
export const QUESTION_KINDS: readonly AlertKind[] = ['paylater_question', 'invoice_match_question', 'payment_method_question', 'refund_match_question', 'wish_match_question'];

export async function answerQuestion(db: Db, alertId: number, yes: boolean, now: Date): Promise<void> {
  const q = await openQuestion(db, alertId, QUESTION_KINDS);
  if (!q) return;
  switch (q.kind as AlertKind) {
    case 'paylater_question':
      return answerPayLater(db, alertId, yes, now);
    case 'invoice_match_question':
      return answerInvoiceQuestion(db, q, yes, now);
    case 'payment_method_question':
      return answerPaymentMethodQuestion(db, q, yes, now);
    case 'refund_match_question':
      return answerRefundQuestion(db, q, yes, now);
    case 'wish_match_question':
      return answerWishQuestion(db, q, yes, now);
  }
}
