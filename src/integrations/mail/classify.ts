import type { Db } from '@/data/db';
import { complete } from '@/integrations/llm/openaiCompatible';
import { MAIL_CLASSIFY_PROMPT } from '@/integrations/llm/prompts/mailClassify';
import { redact } from './redact';

export type MailClass = 'purchase' | 'receipt' | 'bnpl' | 'invoice' | 'refund' | 'shipping' | 'marketing' | 'other';
/** The classes that go on to extraction (§25.4 step 2). */
export const EXTRACTABLE: readonly MailClass[] = ['purchase', 'receipt', 'bnpl', 'invoice', 'refund'];
export interface ClassifyHeader { from: string; subject: string; kindHint?: string | null }

const BNPL_DOMAIN = /@(?:[\w-]+\.)*(klarna|riverty|in3|afterpay)\.[a-z]+$/i;
const RULES: [RegExp, MailClass][] = [
  [/terugbetaling|refund|teruggestort|terugbetaald/, 'refund'],
  [/verzonden|onderweg|\bbezorgd\b|track|shipped|out for delivery/, 'shipping'],
];

// Build spec §27.5's rules on sender and subject; null means the rules cannot tell and the model decides.
export function classifyByRules(h: ClassifyHeader): MailClass | null {
  const s = h.subject.toLowerCase();
  for (const [re, cls] of RULES) if (re.test(s)) return cls;
  const marketing = /nieuwsbrief|newsletter|aanbieding|korting|\bsale\b/.test(s);
  if (BNPL_DOMAIN.test(h.from)) return marketing ? 'marketing' : 'bnpl';
  if (/factuur|invoice|maandoverzicht/.test(s) && h.kindHint === 'invoice') return 'invoice';
  if (/betaalverzoek|tikkie|ideal.*geslaagd|betaling geslaagd|betaalbevestiging/.test(s)) return 'receipt';
  if (/bestelbevestiging|je bestelling|order (confirmed|bevestigd)|orderbevestiging|bedankt voor je bestelling/.test(s)) return 'purchase';
  if (marketing) return 'marketing';
  return null;
}

/** Rules first; only an ambiguous mail costs a (cheap) model call on its first 600 redacted characters. */
export async function classify(db: Db, h: ClassifyHeader, text: string, opts: { fetchImpl?: typeof fetch } = {}): Promise<MailClass> {
  const byRules = classifyByRules(h);
  if (byRules) return byRules;
  const user = JSON.stringify({ from: redact(h.from), subject: redact(h.subject), text: redact(text).slice(0, 600) });
  const r = await complete(db, 'mailClassify', [{ role: 'system', content: MAIL_CLASSIFY_PROMPT.system }, { role: 'user', content: user }], {
    json: true, schema: MAIL_CLASSIFY_PROMPT.schema, promptVersion: MAIL_CLASSIFY_PROMPT.version, maxTokens: 50, fetchImpl: opts.fetchImpl,
  });
  return r.data.class;
}
