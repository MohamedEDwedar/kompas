import { z } from 'zod';
import { extractionMethods, nameList, payLaterProviders } from '@/integrations/liabilities/paylater';

// Build spec §27.5 classification: sender + subject + the first 600 characters of redacted text, closed set.
export const MAIL_CLASSES = ['purchase', 'receipt', 'bnpl', 'invoice', 'refund', 'shipping', 'marketing', 'other'] as const;
export const MAIL_CLASSIFY_PROMPT = {
  version: 'mailClassify@v1',
  system: `You classify Dutch and English e-mails from web shops, payment providers and subscription services.
Answer with one class from this closed set: ${MAIL_CLASSES.join(' | ')}.
- purchase: an order confirmation ("order confirmed", "bestelbevestiging", "je bestelling").
- receipt: a payment confirmation without an order ("betaalverzoek", "Tikkie", "iDEAL betaling geslaagd").
- bnpl: ${nameList(payLaterProviders().filter((p) => p.extractionMethod))} payment plans and reminders, unless it is marketing.
- invoice: a bill or monthly statement from a subscription ("factuur", "invoice", "je maandoverzicht").
- refund: money returned ("terugbetaling", "refund", "geld teruggestort").
- shipping: parcel updates ("verzonden", "onderweg", "bezorgd").
- marketing: newsletters, offers and discounts.
- other: anything else.
Return JSON: {"class": "<one class>"}.`,
  schema: z.object({ class: z.enum(MAIL_CLASSES) }),
} as const;
