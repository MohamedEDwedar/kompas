import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { purchases } from '@/data/schema';
import { closeQuestion, raiseQuestion, type OpenQuestion } from '@/data/repos/questions';
import { getSetting } from '@/data/repos/settings';
import { extractionMethods } from '@/integrations/liabilities/paylater';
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
// sends the purchase to review instead of creating one, and the Inbox asks "How did you pay at <shop> (<amount>)?"
// (payment_method_question: "Paid now" / "Pay later"). Without the mail check (consent), without a key, or when the
// classifier fails, the model's field stands, as today (there is no other model prompt for this).

export const PAYMENT_METHOD_TASK = 'paymentMethod';

type Method = Extraction['payment_method'];
type Choice = ChoiceAnswer<MethodOption>;
/** `ask`: the ask band's disagreement the Inbox asks about — the pay-later method (a known provider's) and the direct one. */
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

// ─── M3's Inbox question (payment_method_question) ───

/** "How did you pay at <shop> (<amount>)?", once per purchase; the mail's pay-later plan is kept for "Pay later". */
export async function raisePaymentMethodQuestion(db: Db, purchaseId: number, e: Extraction, ask: NonNullable<MethodDecision['ask']>, now: Date): Promise<boolean> {
  return raiseQuestion(db, {
    kind: 'payment_method_question', dedupeKey: `payment_method_question:${purchaseId}`, pair: `paymentMethod:${purchaseId}`,
    payload: { purchaseId, shop: e.merchant, cents: e.total_cents, debt: ask.debt, direct: ask.direct, bnpl: e.bnpl ? JSON.stringify(e.bnpl) : null },
  }, now);
}

/**
 * The owner's answer: "Pay later" (`payLater`) files the debt through the provider's liability path, as a mail that
 * said so does; "Paid now" keeps the direct method and the purchase waits for its bank row again. A purchase already
 * on a debt, or gone, is left alone.
 */
export async function answerPaymentMethodQuestion(db: Db, q: OpenQuestion, payLater: boolean, now: Date): Promise<void> {
  const [p] = await db.select().from(purchases).where(eq(purchases.id, Number(q.payload.purchaseId)));
  const debt = String(q.payload.debt ?? '');
  const source = liabilitySources.forPaymentMethod(debt);
  if (p && p.liabilityId == null && (p.status === 'needs_review' || p.status === 'pending')) {
    if (payLater && source) {
      await db.update(purchases).set({ paymentMethod: debt }).where(eq(purchases.id, p.id));
      await source.onMailPurchase(db, p.id, extractionOf(p, debt as Method, q.payload.bnpl), now);
    } else if (!payLater) {
      await db.update(purchases).set({ paymentMethod: String(q.payload.direct ?? p.paymentMethod), status: 'pending' }).where(eq(purchases.id, p.id));
    }
  }
  await closeQuestion(db, q, payLater, now);
}

/** The purchase as the liability path reads a mail's extraction (only the method and the pay-later plan matter there). */
function extractionOf(p: typeof purchases.$inferSelect, method: Method, bnpl: unknown): Extraction {
  let plan: Extraction['bnpl'] = null;
  try {
    plan = typeof bnpl === 'string' ? (JSON.parse(bnpl) as Extraction['bnpl']) : null;
  } catch { /* the plan's default schedule */ }
  return { kind: 'purchase', merchant: p.merchant, order_id: p.orderId, purchased_at: p.purchasedAt.slice(0, 10), total_cents: p.totalCents, currency: 'EUR', payment_method: method, items: [], bnpl: plan, subscription: null, refund_of_order_id: null, confidence: 1 };
}
