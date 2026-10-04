import type { Db } from '@/data/db';
import { generate, system, user as userMessage } from '@/integrations/model';
import { MAIL_CLASSIFY_PROMPT } from '@/integrations/llm/prompts/mailClassify';
import { bnplSenderDomain } from '@/integrations/liabilities/paylater';
import { redact } from './redact';
import type { Band, PaymentClass } from './triage';

export type MailClass = 'purchase' | 'receipt' | 'bnpl' | 'invoice' | 'refund' | 'shipping' | 'marketing' | 'other';
/** The classes that go on to extraction (§25.4 step 2). */
export const EXTRACTABLE: readonly MailClass[] = ['purchase', 'receipt', 'bnpl', 'invoice', 'refund'];
export interface ClassifyHeader { from: string; subject: string; kindHint?: string | null }

const BNPL_DOMAIN = bnplSenderDomain;
const RULES: [RegExp, MailClass][] = [
  [/terugbetaling|refund|teruggestort|terugbetaald/, 'refund'],
  [/verzonden|onderweg|\bbezorgd\b|track|shipped|out for delivery/, 'shipping'],
];

/** The marketing subject rule; mail triage also uses it to drop mail before any Jev call (spec §4.1). */
export const isMarketingSubject = (subject: string) => /nieuwsbrief|newsletter|aanbieding|korting|\bsale\b/.test(subject.toLowerCase());

// Build spec §27.5's rules on sender and subject; null means the rules cannot tell and the model decides.
export function classifyByRules(h: ClassifyHeader): MailClass | null {
  const s = h.subject.toLowerCase();
  for (const [re, cls] of RULES) if (re.test(s)) return cls;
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
  const user = JSON.stringify({ from: redact(h.from), subject: redact(h.subject), text: redact(text).slice(0, 600) });
  const r = await generate(db, {
    task: 'mailClassify', promptVersion: MAIL_CLASSIFY_PROMPT.version, messages: [system(MAIL_CLASSIFY_PROMPT.system), userMessage(user)], output: { json: MAIL_CLASSIFY_PROMPT.schema }, maxTokens: 50,
  }, { fetchImpl: opts.fetchImpl });
  return r.data.class;
}
