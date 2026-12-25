import type { Db } from '@/data/db';
import { generate, system, user as userMessage } from '@/integrations/model';
import { MAIL_CLASSIFY_PROMPT } from '@/integrations/llm/prompts/mailClassify';
import { bnplSenderDomain } from '@/lib/paylater';
import { publicSender } from './publicMail';
import { redact } from './redact';
import type { Band, PaymentClass } from './triage';

/** `cancelled`: only by its subject (isCancelledOrder); the model and the classifier are never asked for it. */
export type MailClass = 'purchase' | 'receipt' | 'bnpl' | 'invoice' | 'refund' | 'cancelled' | 'shipping' | 'marketing' | 'other';
/** The classes that go on to extraction (§25.4 step 2). */
export const EXTRACTABLE: readonly MailClass[] = ['purchase', 'receipt', 'bnpl', 'invoice', 'refund', 'cancelled'];
export interface ClassifyHeader { from: string; subject: string; kindHint?: string | null }

const BNPL_DOMAIN = bnplSenderDomain;
const REFUND = /terugbetaling|refund|teruggestort|terugbetaald/;
const SHIPPING = /verzonden|onderweg|\bbezorgd\b|track|shipped|out for delivery/;

const ORDER_WORD = /bestelling|\border|aankoop|purchase/;
const CANCELLED = /geannuleerd|annulering(?!s)|\bcancell?ed\b|\bcancellation\b/;
// What is off is a part of the order, or its return, delivery or payment; or the subject is a request, a warning, the terms or a question.
const NOT_CANCELLED = new RegExp([
  'artikel|\\bitems?\\b|product|gedeelte|\\bdeel|\\bpart|uit (je|uw|de) bestelling|from (your|the) order',
  'retour|\\breturn|bezorg|lever|deliver|afspraak|appointment|betaling|payment',
  '\\bniet\\b|\\bnot\\b|cannot|can.t\\b|unable|verzoek|aanvraag|request|ontvangen|received',
  '\\bwordt\\b|worden|\\bzal\\b|\\bwill\\b|\\bmay\\b|\\bbeing\\b|about to|avoid|voorkom|dreigt|mogelijk|tenzij|unless',
  'gratis|kosteloos|kosteloze|\\bfree\\b|voorwaarden|policy|\\?',
].join('|'));
/**
 * The subject says that a whole order was cancelled ("Je bestelling is geannuleerd", "Your order has been cancelled"). In doubt it does not:
 * an order that stays in Shops can be seen and deleted, one that is gone cannot.
 */
export function isCancelledOrder(subject: string): boolean {
  const s = subject.toLowerCase();
  return ORDER_WORD.test(s) && CANCELLED.test(s) && !NOT_CANCELLED.test(s);
}

/** The marketing subject rule; mail triage also uses it to drop mail before any Jev call (spec §4.1). */
export const isMarketingSubject = (subject: string) => /nieuwsbrief|newsletter|aanbieding|korting|\bsale\b/.test(subject.toLowerCase());

// Build spec §27.5's rules on sender and subject; null means the rules cannot tell and the model decides.
export function classifyByRules(h: ClassifyHeader): MailClass | null {
  const s = h.subject.toLowerCase();
  if (REFUND.test(s)) return 'refund';
  if (isCancelledOrder(s)) return 'cancelled';
  if (SHIPPING.test(s)) return 'shipping';
  const marketing = isMarketingSubject(s);
  if (BNPL_DOMAIN.test(h.from)) return marketing ? 'marketing' : 'bnpl';
  if (/factuur|invoice|maandoverzicht/.test(s) && h.kindHint === 'invoice') return 'invoice';
  if (/betaalverzoek|tikkie|ideal.*geslaagd|betaling geslaagd|betaalbevestiging/.test(s)) return 'receipt';
  if (/bestelbevestiging|je bestelling|order (confirmed|bevestigd)|orderbevestiging|bedankt voor je bestelling/.test(s)) return 'purchase';
  if (marketing) return 'marketing';
  return null;
}

/**
 * Rules first; then Jev's payment answer when the mail was triaged at check or act (mail triage spec §4.3); only
 * an ambiguous mail without one costs a (cheap) model call on its first 600 redacted characters.
 */
export async function classify(db: Db, h: ClassifyHeader, text: string, opts: { fetchImpl?: typeof fetch; payment?: { cls: PaymentClass; band: Band } | null } = {}): Promise<MailClass> {
  const byRules = classifyByRules(h);
  if (byRules) return byRules;
  if (opts.payment && opts.payment.band !== 'ignore') return opts.payment.cls === 'none' ? 'other' : opts.payment.cls;
  const user = JSON.stringify({ from: publicSender(h.from) ?? redact(h.from), subject: redact(h.subject), text: redact(text).slice(0, 600) });
  const r = await generate(db, {
    task: 'mailClassify', promptVersion: MAIL_CLASSIFY_PROMPT.version, messages: [system(MAIL_CLASSIFY_PROMPT.system), userMessage(user)], output: { json: MAIL_CLASSIFY_PROMPT.schema }, maxTokens: 50,
  }, { fetchImpl: opts.fetchImpl });
  return r.data.class;
}
