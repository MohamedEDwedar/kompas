import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { engineFor, jevKey } from '@/integrations/ai/route';
import { buildBatch } from '@/integrations/typesafe/batch';
import { systemOne, TypeSafeAuthError, type Answer } from '@/integrations/typesafe/client';
import { log } from '@/lib/log';
import type { Extraction } from './extract';
import { BAND_ACT, BAND_CHECK, DEBT_METHODS, METHOD_TEXT_CHARS, methodQuestion, PAYMENT_METHOD_VERSION } from './extractQuestions';
import { htmlToText } from './htmlToText';
import { redact } from './redact';
import type { MailMessage } from './types';

// M3 (Jev everywhere, spec §3): Jev reads how an order mail says it was paid and checks the model's
// `payment_method`. At ≥ 0.80 a different answer wins; at 0.50–0.80 a disagreement that decides a debt sends the
// purchase to review instead of creating one. Without the mail check (consent), without a key, or when Jev fails,
// the model's field stands, as today (there is no other model prompt for this).

export const PAYMENT_METHOD_TASK = 'paymentMethod';

type Method = Extraction['payment_method'];
type Choice = Extract<Answer, { type: 'choice' }>;
export interface MethodDecision { method: Method; review: boolean }

const EXTRACTION_METHODS: ReadonlySet<string> = new Set<Method>(['ideal', 'card', 'paypal', 'klarna', 'riverty', 'in3', 'giftcard', 'unknown']);

/** The method to store and whether the purchase waits for review (no debt is made then). */
export function decideMethod(model: Method, a: Choice | undefined): MethodDecision {
  if (!a || a.choice === model) return { method: model, review: false };
  if (a.confidence >= BAND_ACT) {
    // A pay-later kind no known provider covers cannot become a liability: the purchase waits for the owner.
    return EXTRACTION_METHODS.has(a.choice) ? { method: a.choice as Method, review: false } : { method: 'unknown', review: true };
  }
  if (a.confidence >= BAND_CHECK && (DEBT_METHODS.has(model) || DEBT_METHODS.has(a.choice))) return { method: model, review: true };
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
  if (!idx.length || !(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, PAYMENT_METHOD_TASK)) !== 'jev') return out;
  const key = await jevKey(db);
  if (!key) return out;
  const text = redact(m.html ? htmlToText(m.html) : m.text).slice(0, METHOD_TEXT_CHARS);
  const shared = { mail: { from: senderDomain(m.from), subject: redact(m.subject), text } };
  const items = idx.map(([e]) => ({ state: { merchant: e.merchant, total: eur(e.total_cents) }, questions: (path: string) => ({ [path]: methodQuestion(path) }) }));
  const pathOf = (_: unknown, i: number) => `o${i}`;
  const answers: Record<string, Answer> = {};
  try {
    for (const req of buildBatch(items, pathOf, undefined, { shared })) Object.assign(answers, await systemOne(db, key, req, opts.triageFetch, { task: PAYMENT_METHOD_TASK, promptVersion: PAYMENT_METHOD_VERSION }));
  } catch (e) {
    if (e instanceof TypeSafeAuthError) await setSetting(db, 'mailTriage.keyRefused', true);
    log.warn('paymentMethod: jev failed', String(e).slice(0, 120));
    return out;
  }
  idx.forEach(([e, i], n) => out.set(i, decideMethod(e.payment_method, answers[pathOf(null, n)] as Choice | undefined)));
  return out;
}
