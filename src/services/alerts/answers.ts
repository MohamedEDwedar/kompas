import { and, eq, gte, lt } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { commitments, transactions } from '@/data/schema';
import { deactivateCommitment, setCommitmentAmount } from '@/data/repos/planWrite';
import { closeQuestion, openQuestion, type OpenQuestion } from '@/data/repos/questions';
import { keepShared, leaveEnded, shareAgain, stopEnded } from '@/data/repos/sharedCosts';
import { answerInvoiceQuestion, answerRefundQuestion } from '@/integrations/mail/match';
import { answerWishQuestion } from '@/services/sync/steps/matchWishes';
import { aliveSince } from './context';
import type { AlertKind } from './types';

// The Inbox's question rows (Jev everywhere) answer in the row itself: `yes` is the answer the pressed button gives. Each kind
// carries out its own answer and marks the row read; an answered row, or another kind's id, does nothing. The pay-later and
// payment-method questions are gone (C1 decision 7.2): stored rows render read-only, and a repair settles an open pay-later one.
export const QUESTION_KINDS: readonly AlertKind[] = ['invoice_match_question', 'refund_match_question', 'wish_match_question', 'commitment_missing', 'commitment_price_rise', 'share_again_question', 'share_end_question'];

/**
 * "Netflix did not come through. Cancelled?": Yes ends the fixed cost (its history and links stay); No keeps it, for this
 * occurrence only. A debit can arrive after the question was raised, so Yes looks again. A row that does not say which
 * cost or which day, like one stored before C10, ends nothing: it is only closed.
 */
export async function answerMissing(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  const { commitmentId: id, expectedDate: due } = q.payload;
  if (yes && typeof id === 'number' && typeof due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(due)) {
    const [cost] = await db.select({ cadence: commitments.cadence }).from(commitments).where(eq(commitments.id, id));
    const [paid] = await db.select({ id: transactions.id }).from(transactions)
      .where(and(eq(transactions.commitmentId, id), gte(transactions.bookingDate, aliveSince(due, cost?.cadence ?? 'monthly')), lt(transactions.amountCents, 0))).limit(1);
    if (!paid) await deactivateCommitment(db, id);
  }
  await closeQuestion(db, q, yes, now);
}

/** "Netflix went from € 13,99 to € 15,99": Update amount writes the new price, unless the amount changed since. */
export async function answerPriceRise(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  const id = Number(q.payload.commitmentId), from = Number(q.payload.fromCents), to = Number(q.payload.toCents);
  if (yes && Number.isInteger(id) && Number.isInteger(to) && to > 0) {
    const [c] = await db.select({ amount: commitments.amountCents }).from(commitments).where(and(eq(commitments.id, id), eq(commitments.active, 1)));
    if (c && c.amount === from) await setCommitmentAmount(db, id, to, now);
  }
  await closeQuestion(db, q, yes, now);
}

/** "Netflix was paid again on 12 Sep. Share it again, from that bill on?" */
async function answerShareAgain(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  const { commitmentId: id, bill } = q.payload;
  if (typeof id === 'number' && typeof bill === 'string') await (yes ? shareAgain(db, id, bill, now) : leaveEnded(db, id));
  await closeQuestion(db, q, yes, now);
}
/** "Has Netflix ended? It is still shared.": Stop sharing, or Keep. */
async function answerShareEnd(db: Db, q: OpenQuestion, stop: boolean, now: Date): Promise<void> {
  const { commitmentId: id, endDate } = q.payload;
  if (typeof id === 'number' && typeof endDate === 'string') await (stop ? stopEnded(db, id, now) : keepShared(db, id, endDate));
  await closeQuestion(db, q, stop, now);
}

export async function answerQuestion(db: Db, alertId: number, yes: boolean, now: Date): Promise<void> {
  const q = await openQuestion(db, alertId, QUESTION_KINDS);
  if (!q) return;
  switch (q.kind as AlertKind) {
    case 'invoice_match_question':
      return answerInvoiceQuestion(db, q, yes, now);
    case 'refund_match_question':
      return answerRefundQuestion(db, q, yes, now);
    case 'wish_match_question':
      return answerWishQuestion(db, q, yes, now);
    case 'commitment_missing':
      return answerMissing(db, q, yes, now);
    case 'commitment_price_rise':
      return answerPriceRise(db, q, yes, now);
    case 'share_again_question':
      return answerShareAgain(db, q, yes, now);
    case 'share_end_question':
      return answerShareEnd(db, q, yes, now);
  }
}
