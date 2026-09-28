import type { Db } from '@/data/db';
import { generate, system, user as userMessage } from '@/integrations/model';
import { ExtractionSchema, MAIL_EXTRACT_PROMPT, type Extraction } from '@/integrations/llm/prompts/mailExtract';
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
  return r.data;
}
