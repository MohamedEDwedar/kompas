import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { extractionMethods } from '@/lib/paylater';
import { liabilitySources } from '@/integrations/liabilities/registry';
import { engineFor } from '@/integrations/ai/route';
import { band, classifyBatched, partialAnswers, type ChoiceAnswer } from '@/integrations/classifier';
import { log } from '@/lib/log';
import type { Extraction } from './extract';
import { DEBT_METHODS, METHOD_TEXT_CHARS, methodQuestion, PAYMENT_METHOD_VERSION, type MethodOption } from './extractQuestions';
import { htmlToText } from './htmlToText';
import { redact } from './redact';
import type { MailMessage } from './types';

// M3 (Jev everywhere, spec §3): the classifier reads how an order mail says it was paid and checks the model's
// `payment_method`. At act (≥ 0.80) a different answer wins; at ask (0.50–0.80) a disagreement that decides a debt
// records the debt side's method anyway (Clarity C1 decision 7.2: no question, `recordedMethod`). Without the mail check (consent), without a key, or when the
// classifier fails, the model's field stands, as today (there is no other model prompt for this).

export const PAYMENT_METHOD_TASK = 'paymentMethod';

type Method = Extraction['payment_method'];
type Choice = ChoiceAnswer<MethodOption>;
/** `ask`: the ask band's disagreement — the pay-later method (a known provider's) and the direct one; `recordedMethod` records the debt side. */
export interface MethodDecision { method: Method; review: boolean; ask?: { debt: string; direct: string } }

const EXTRACTION_METHODS: ReadonlySet<string> = new Set(['ideal', 'card', 'paypal', ...extractionMethods(), 'giftcard', 'unknown']);

/** The method to store and whether the purchase waits for review (no debt is made then). */
export function decideMethod(model: Method, a: Choice | undefined): MethodDecision {
  if (!a || a.choice === model) return { method: model, review: false };
  const b = band(PAYMENT_METHOD_TASK, a.confidence);
  if (b === 'act') {
    // A pay-later kind no known provider covers cannot become a liability: the purchase waits for the owner.
    return EXTRACTION_METHODS.has(a.choice) ? { method: a.choice as Method, review: false } : { method: 'unknown', review: true };
  }
  if (b === 'ask' && (DEBT_METHODS.has(model) || DEBT_METHODS.has(a.choice))) return { method: model, review: true };
  return { method: model, review: false };
}

const senderDomain = (from: string) => (from.split('@').pop() ?? '').replace(/>$/, '');
const eur = (cents: number) => Math.round(cents) / 100;

/**
 * One fan-out request per mail for its purchases (`o<n>`): the sender's domain, the redacted subject and text (cut),
 * and per purchase the shop and total. Returns the decision per extraction index; empty when not asked or on failure.
 */
export async function checkPaymentMethods(db: Db, m: MailMessage, es: Extraction[], opts: { triageFetch?: typeof fetch } = {}): Promise<Map<number, MethodDecision>> {
  const out = new Map<number, MethodDecision>();
  const idx = es.map((e, i) => [e, i] as const).filter(([e]) => e.kind !== 'refund' && e.kind !== 'invoice');
  if (!idx.length || !(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, PAYMENT_METHOD_TASK)) !== 'classifier') return out;
  const text = redact(m.html ? htmlToText(m.html) : m.text).slice(0, METHOD_TEXT_CHARS);
  const shared = { mail: { from: senderDomain(m.from), subject: redact(m.subject), text } };
  const items = idx.map(([e]) => ({ state: { merchant: e.merchant, total: eur(e.total_cents) }, questions: (path: string) => ({ [path]: methodQuestion(path) }) }));
  const pathOf = (_: unknown, i: number) => `o${i}`;
  const answers: Record<string, Choice> = {};
  try {
    Object.assign(answers, await classifyBatched(db, { task: PAYMENT_METHOD_TASK, promptVersion: PAYMENT_METHOD_VERSION }, items, pathOf, { fetch: opts.triageFetch, shared }));
  } catch (e) {
    log.warn('paymentMethod: jev failed', String(e).slice(0, 120));
    Object.assign(answers, partialAnswers(e));
    if (!Object.keys(answers).length) return out;
  }
  idx.forEach(([e, i], n) => {
    const a = answers[pathOf(null, n)] as Choice | undefined;
    const d = decideMethod(e.payment_method, a);
    out.set(i, { ...d, ...askOf(e.payment_method, a, d) });
  });
  return out;
}

/**
 * The Inbox question for a review in the ask band: one side a pay-later method a known provider files a debt for
 * (a known pay-later provider), the other a direct one. Another provider's pay-later kind, or two pay-later methods, cannot
 * be answered by "Paid now / Pay later": review only, as before.
 */
function askOf(model: Method, a: Choice | undefined, d: MethodDecision): Pick<MethodDecision, 'ask'> {
  if (!a || !d.review || band(PAYMENT_METHOD_TASK, a.confidence) !== 'ask') return {};
  const [debt, direct] = DEBT_METHODS.has(model) ? [model, a.choice] : [a.choice, model];
  return !DEBT_METHODS.has(direct) && liabilitySources.forPaymentMethod(debt) ? { ask: { debt, direct } } : {};
}
