import type { Db } from '@/data/db';
import { generate, system, user as userMessage } from '@/integrations/model';
import { ExtractionSchema, MAIL_EXTRACT_PROMPT, type Extraction } from '@/integrations/llm/prompts/mailExtract';
import { log } from '@/lib/log';
import { htmlToText } from './htmlToText';
import { redact } from './redact';
import type { MailClass } from './classify';
import type { MailMessage } from './types';

export type { Extraction };
export { ExtractionSchema };

// Bounds the cost of one extraction; order mails fit well inside it.
const MAX_TEXT = 12_000;

/** The sender's domain only: the model needs the shop, not an address (§25.6). */
const senderDomain = (from: string) => from.split('@').pop() ?? '';

// Phone spec §25.4 step 3: stripped, redacted text → the model → the zod schema (the adapter retries once with
// the validator's error, then throws ModelError('schema')). Attachments are not read: RN has no PDF text layer
// and no page renderer for the vision model.
// ponytail: PDF invoices (kassabon PDFs) need a native text extractor before ATTACHMENT_TEXT can be added.
export async function extract(db: Db, m: MailMessage, cls: MailClass, opts: { fetchImpl?: typeof fetch } = {}): Promise<Extraction[]> {
  const text = redact(m.html ? htmlToText(m.html) : m.text).slice(0, MAX_TEXT);
  const user = [`FROM: ${senderDomain(m.from)}`, `SUBJECT: ${redact(m.subject)}`, `RECEIVED: ${m.receivedAt.slice(0, 10)}`, `CLASS: ${cls}`, '', text].join('\n');
  const r = await generate(db, {
    task: 'mailExtract', promptVersion: MAIL_EXTRACT_PROMPT.version, messages: [system(MAIL_EXTRACT_PROMPT.system), userMessage(user)], output: { json: ExtractionSchema },
  }, { fetchImpl: opts.fetchImpl });
  return r.data.filter((e) => {
    const reason = dropReason(e, m.receivedAt);
    if (reason) log.info('mail.extract dropped', { reason }); // a code only, never the mail's content
    return !reason;
  });
}

const DAY_MS = 24 * 3600_000;
/** The model's money and date fields are not trusted: a non-EUR, empty or implausibly dated extraction is dropped. */
function dropReason(e: Extraction, receivedAt: string): 'currency' | 'total' | 'date' | null {
  if (e.currency.toUpperCase() !== 'EUR') return 'currency';
  if (e.total_cents <= 0) return 'total';
  if (!e.purchased_at) return null;
  const at = Date.parse(e.purchased_at), got = Date.parse(receivedAt.slice(0, 10));
  return Number.isNaN(got) || (at >= got - DAY_MS && at <= got + 400 * DAY_MS) ? null : 'date';
}
