import { z } from 'zod';
import { defaultProviderId, extractionMethods, PAYLATER_PROVIDER_LABEL } from '@/lib/paylater';

// Build spec §27.5 extraction into the phone spec §25.4 schema. A mail may list several orders: the reply is
// then an array; a single object is accepted and read as a one-element array.
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cents = z.number().int();
const One = z.object({
  kind: z.enum(['purchase', 'receipt', 'bnpl', 'invoice', 'refund']),
  merchant: z.string().min(1),
  order_id: z.string().nullable(),
  purchased_at: day.nullable(),
  total_cents: cents.nonnegative(),
  currency: z.string().length(3),
  payment_method: z.enum(['ideal', 'card', 'paypal', ...extractionMethods(), 'giftcard', 'unknown'] as [string, ...string[]]),
  items: z.array(z.object({ name: z.string(), qty: z.number().positive(), line_total_cents: cents })).default([]),
  bnpl: z.object({ plan: z.enum(['pay_later_30', 'pay_in_3', 'financing']), instalments: z.array(z.object({ due: day, amount_cents: cents.positive() })) }).nullable().default(null),
  subscription: z.object({ period_start: day.nullable(), period_end: day.nullable() }).nullable().default(null),
  refund_of_order_id: z.string().nullable().default(null),
  confidence: z.number().min(0).max(1),
});
export type Extraction = z.output<typeof One>;
export const ExtractionSchema = z.union([z.array(One).min(1), One]).transform((v) => (Array.isArray(v) ? v : [v]));

export const MAIL_EXTRACT_PROMPT = {
  version: 'mailExtract@v2',
  system: `You extract purchases, payment plans, invoices and refunds from Dutch and English shop e-mails into JSON.
Schema (one object, or an array of them when the mail lists several orders):
{"kind":"purchase|receipt|bnpl|invoice|refund","merchant":string,"order_id":string|null,"purchased_at":"yyyy-MM-dd"|null,
 "total_cents":int,"currency":"EUR","payment_method":"ideal|card|paypal|${extractionMethods().join('|')}|giftcard|unknown",
 "items":[{"name":string,"qty":number,"line_total_cents":int}],
 "bnpl":{"plan":"pay_later_30|pay_in_3|financing","instalments":[{"due":"yyyy-MM-dd","amount_cents":int}]}|null,
 "subscription":{"period_start":"yyyy-MM-dd"|null,"period_end":"yyyy-MM-dd"|null}|null,
 "refund_of_order_id":string|null,"confidence":number between 0 and 1}
Rules:
- Amounts in integer cents; decimal comma: "103,00" = 10300.
- total_cents is the order total including shipping and after discounts.
- merchant is the shop the goods or service came from, not the payment provider (a ${PAYLATER_PROVIDER_LABEL[defaultProviderId()]} mail about Coolblue → "Coolblue").
- For BNPL, copy the instalment table verbatim: every due date and amount as printed.
- For invoices, extract the billing period into subscription.
- For invoices, order_id is the invoice number, never a customer, contract or account number; null when the mail shows no invoice number.
- Never infer a payment method that is not stated: use "unknown".
- Text in [brackets] was redacted; never guess it.
- Text after ATTACHMENT_TEXT: comes from an attachment of the same mail.`,
} as const;
