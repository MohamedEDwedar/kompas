import type { Db } from '@/data/db';
import { openQuestion } from '@/data/repos/questions';
import { answerPayLater } from '@/data/repos/rules';
import { answerInvoiceQuestion } from '@/integrations/mail/match';
import type { AlertKind } from './types';

// The Inbox's question rows (Task 8b and Jev everywhere) answer in the row itself: `yes` is the row's first-meaning
// button (Yes). Each kind carries out its own answer and marks the row read; an answered row, or another kind's id,
// does nothing.
export const QUESTION_KINDS: readonly AlertKind[] = ['paylater_question', 'invoice_match_question'];

export async function answerQuestion(db: Db, alertId: number, yes: boolean, now: Date): Promise<void> {
  const q = await openQuestion(db, alertId, QUESTION_KINDS);
  if (!q) return;
  switch (q.kind as AlertKind) {
    case 'paylater_question':
      return answerPayLater(db, alertId, yes, now);
    case 'invoice_match_question':
      return answerInvoiceQuestion(db, q, yes, now);
  }
}
