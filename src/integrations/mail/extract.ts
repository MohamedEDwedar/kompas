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
export async function extract(db: Db, m: MailMessage, cls: MailClass, opts: { fetchImpl?: typeof fetch } = {}): Promise<Extracted[]> {
  const text = redact(m.html ? htmlToText(m.html) : m.text).slice(0, MAX_TEXT);
  const user = [`FROM: ${senderDomain(m.from)}`, `SUBJECT: ${redact(m.subject)}`, `RECEIVED: ${m.receivedAt.slice(0, 10)}`, `CLASS: ${cls === 'cancelled' ? 'purchase' : cls}`, '', text].join('\n');
  const r = await generate(db, {
    task: 'mailExtract', promptVersion: MAIL_EXTRACT_PROMPT.version, messages: [system(MAIL_EXTRACT_PROMPT.system), userMessage(user)], output: { json: ExtractionSchema },
  }, { fetchImpl: opts.fetchImpl });
  return r.data.flatMap((e): Extracted[] => {
    const reason = dropReason(e, m.receivedAt, cls === 'cancelled');
    if (!reason) return [e];
    if (reason === 'date' && isEarlierOrder(e, m.receivedAt)) return [{ ...e, backdated: true }];
    log.info('mail.extract dropped', { reason }); // a code only, never the mail's content
    return [];
  });
}

/** `backdated`: an order dated before its mail. It may only update a stored order with its number, never make a receipt. */
export type Extracted = Extraction & { backdated?: true };
// A later mail about an order (C10) often states the order's own date: up to this long before the mail that is believable.
const EARLIER_DAYS = 60;
function isEarlierOrder(e: Extraction, receivedAt: string): boolean {
  const early = Date.parse(receivedAt.slice(0, 10)) - Date.parse(e.purchased_at!);
  return (e.kind === 'purchase' || e.kind === 'receipt' || e.kind === 'bnpl') && early > 0 && early <= EARLIER_DAYS * DAY_MS;
}

const DAY_MS = 24 * 3600_000;
/** The model's money and date fields are not trusted: a non-EUR, empty or implausibly dated extraction is dropped. */
function dropReason(e: Extraction, receivedAt: string, cancelled: boolean): 'currency' | 'total' | 'date' | null {
  if (e.currency.toUpperCase() !== 'EUR') return 'currency';
  if (e.total_cents <= 0 && !cancelled) return 'total'; // a cancellation often states none: it is about an order, not an amount
  if (!e.purchased_at) return null;
  const at = Date.parse(e.purchased_at), got = Date.parse(receivedAt.slice(0, 10));
  return Number.isNaN(got) || (at >= got - DAY_MS && at <= got + 400 * DAY_MS) ? null : 'date';
}
