import { ADVICE_QUESTION } from '@/integrations/llm/guardQuestions';
import { INTENT_QUESTION } from '@/integrations/llm/chatQuestions';
import { categoryQuestion, type Direction } from '@/integrations/ai/classifyQuestions';
import { invoiceQuestion, type CommitmentOption } from '@/integrations/mail/invoiceQuestions';
import { methodQuestion, refundQuestion, type PurchaseOption } from '@/integrations/mail/extractQuestions';
import { orderMatchQuestion } from '@/integrations/mail/matchQuestions';
import { transactionalQuestion } from '@/integrations/mail/senderQuestions';
import { TRIAGE_QUESTIONS } from '@/integrations/mail/triageQuestions';
import { productQuestion } from '@/integrations/receipts/productQuestions';
import { kindQuestion } from '@/services/recurring/recurringQuestions';
import { matchQuestion, payeeTypeQuestion } from '@/services/stores/storeQuestions';
import { wishQuestion } from '@/services/wishes/wishQuestions';
import { equivalenceQuestion, listWordQuestion, type CandidateFacts } from '@/services/shopping/shoppingQuestions';
import type { Question } from '../types';
import type { EvalCase, EvalSet, RecordedResponse } from './run';
import h1 from '../../../../tests/fixtures/jev/h1-recurring.set.json';
import h1Answers from '../../../../tests/fixtures/jev/h1-recurring.answers.json';
import h2 from '../../../../tests/fixtures/jev/h2-invoice.set.json';
import h2Answers from '../../../../tests/fixtures/jev/h2-invoice.answers.json';
import h3 from '../../../../tests/fixtures/jev/h3-products.set.json';
import h3Answers from '../../../../tests/fixtures/jev/h3-products.answers.json';
import m1 from '../../../../tests/fixtures/jev/m1-order-match.set.json';
import m1Answers from '../../../../tests/fixtures/jev/m1-order-match.answers.json';
import m3 from '../../../../tests/fixtures/jev/m3-payment-method.set.json';
import m3Answers from '../../../../tests/fixtures/jev/m3-payment-method.answers.json';
import m4 from '../../../../tests/fixtures/jev/m4-refund.set.json';
import m4Answers from '../../../../tests/fixtures/jev/m4-refund.answers.json';
import m5 from '../../../../tests/fixtures/jev/m5-wish.set.json';
import m5Answers from '../../../../tests/fixtures/jev/m5-wish.answers.json';
import m6 from '../../../../tests/fixtures/jev/m6-sender.set.json';
import m6Answers from '../../../../tests/fixtures/jev/m6-sender.answers.json';
import m8 from '../../../../tests/fixtures/jev/m8-tone-guard.set.json';
import m8Answers from '../../../../tests/fixtures/jev/m8-tone-guard.answers.json';
import m9 from '../../../../tests/fixtures/jev/m9-chat-routing.set.json';
import m9Answers from '../../../../tests/fixtures/jev/m9-chat-routing.answers.json';
import t1 from '../../../../tests/fixtures/jev/t1-mail-triage.set.json';
import t1Answers from '../../../../tests/fixtures/jev/t1-mail-triage.answers.json';
import w1 from '../../../../tests/fixtures/jev/w1-store-match.set.json';
import w1Answers from '../../../../tests/fixtures/jev/w1-store-match.answers.json';
import w2 from '../../../../tests/fixtures/jev/w2-payee-type.set.json';
import w2Answers from '../../../../tests/fixtures/jev/w2-payee-type.answers.json';
import c1 from '../../../../tests/fixtures/jev/c1-categorise.set.json';
import c1Answers from '../../../../tests/fixtures/jev/c1-categorise.answers.json';
import l1 from '../../../../tests/fixtures/jev/l1-list-word.set.json';
import l1Answers from '../../../../tests/fixtures/jev/l1-list-word.answers.json';
import e1 from '../../../../tests/fixtures/jev/e1-equivalence.set.json';
import e1Answers from '../../../../tests/fixtures/jev/e1-equivalence.answers.json';

// Task 9 (Jev everywhere): every area's labelled set (tests/fixtures/jev/<file>.set.json), asked with the area's own
// question from its questions file, and its recorded answers (<file>.answers.json, recorded live by
// tools/jev-eval.ts). The jest eval tests judge the recorded answers by the task's bands (config/classifier.json);
// tools/jev-eval.ts re-asks Jev and reports the accuracy per band and at candidate act thresholds.

/** A case with what its question needs besides the state. */
export type AreaCase = EvalCase & {
  direction?: Direction;
  withheld?: boolean;
  subcategory?: string;
  costs?: Record<string, CommitmentOption>;
  purchases?: Record<string, PurchaseOption>;
};

export interface EvalArea {
  /** Short name (tools/jev-eval.ts --area). */
  id: string;
  /** The set file's name in tests/fixtures/jev/. */
  file: string;
  set: EvalSet;
  question: (c: AreaCase, path: string) => Question;
  /**
   * The call site asks one request per item, the item's state at the root (a mail, a text, a question, a receipt):
   * the live run does too, and the question ignores `path`. Otherwise the cases are batched as the call site batches
   * its items, each case's state at its path.
   */
  perCase?: boolean;
  /** The call site asks one request per item with the item's state at its path (addItem's listWord). */
  single?: boolean;
  answers: RecordedResponse;
}

const area = (id: string, file: string, set: unknown, answers: unknown, question: EvalArea['question'], perCase = false, single = false): EvalArea => ({ id, file, set: set as EvalSet, question, perCase, single, answers: answers as RecordedResponse });

export const AREAS: EvalArea[] = [
  area('triage', 't1-mail-triage', t1, t1Answers, () => TRIAGE_QUESTIONS.payment, true),
  area('categorise', 'c1-categorise', c1, c1Answers, (c, path) => categoryQuestion(path, c.direction ?? 'out', c.withheld)),
  area('recurring', 'h1-recurring', h1, h1Answers, (c, path) => kindQuestion(path, (c.state as { direction: 'out' | 'in' }).direction)),
  area('product', 'h3-products', h3, h3Answers, (c) => productQuestion('p0', c.subcategory ?? '', c.options ?? []), true),
  area('paymentMethod', 'm3-payment-method', m3, m3Answers, () => methodQuestion('o0'), true),
  area('refund', 'm4-refund', m4, m4Answers, (c) => refundQuestion(c.purchases ?? {}), true),
  area('invoice', 'h2-invoice', h2, h2Answers, (c) => invoiceQuestion(c.costs ?? {}), true),
  area('orderMatch', 'm1-order-match', m1, m1Answers, (_c, path) => orderMatchQuestion(path)),
  area('wish', 'm5-wish', m5, m5Answers, (_c, path) => wishQuestion(path)),
  area('sender', 'm6-sender', m6, m6Answers, (_c, path) => transactionalQuestion(path)),
  area('toneGuard', 'm8-tone-guard', m8, m8Answers, () => ADVICE_QUESTION, true),
  area('chat', 'm9-chat-routing', m9, m9Answers, () => INTENT_QUESTION, true),
  area('storeMatch', 'w1-store-match', w1, w1Answers, (_c, path) => matchQuestion(path)),
  area('l1', 'l1-list-word', l1, l1Answers, (c, path) => listWordQuestion(path, (c.state as { candidates: CandidateFacts[] }).candidates), false, true),
  area('e1', 'e1-equivalence', e1, e1Answers, (_c, path) => equivalenceQuestion(path)),
  area('payeeType', 'w2-payee-type', w2, w2Answers, (_c, path) => payeeTypeQuestion(path)),
];

export const areaById = (id: string): EvalArea => {
  const a = AREAS.find((x) => x.id === id);
  if (!a) throw new Error(`no eval area ${id}`);
  return a;
};
