import cfg from '../../../config/typesafe.json';
import type { Question } from '@/integrations/typesafe/client';

// M3 and M4 (Jev everywhere, spec §3): the TypeSafe Jev questions that check what the model extracted from an order or
// refund mail, and every threshold their answers are judged by, in one file so the wording can be reviewed and tuned
// in one place. Instructions are English (Jev's best language); the mail stays as received, redacted first (redact.ts).
// Question ids are ours (`o0`, `refund`) and never reach the model; each question points at the state by path.

/** Confidence bands (config/typesafe.json): act ≥ 0.80; check 0.50–0.80; below, today's result stands. */
export const BAND_ACT: number = cfg.bands.act;
export const BAND_CHECK: number = cfg.bands.check;

// ─── M3 · Payment method in an order mail ───
// State: { mail: { from (the sender's domain), subject, text (redacted, cut) }, o<n>: { merchant, total } }. Asked only
// with the mail check on (the owner's consent for mail to go to TypeSafe) and a key; the model's own field is not sent.

export const PAYMENT_METHOD_VERSION = 'paymentMethod.jev@v1';
/** How much of the redacted mail text goes to Jev: the payment line sits near the total. */
export const METHOD_TEXT_CHARS = 1500;

/** The extraction's own methods (prompts/mailExtract.ts) and the pay-later kinds no known provider covers. */
export const METHOD_OPTIONS = ['ideal', 'card', 'paypal', 'klarna', 'riverty', 'in3', 'giftcard', 'pay_later_30', 'pay_in_3', 'financing', 'unknown'] as const;
export type MethodOption = (typeof METHOD_OPTIONS)[number];
/** Methods that make a debt: the three providers Kompas files liabilities for, and the other pay-later kinds. */
export const DEBT_METHODS: ReadonlySet<string> = new Set<MethodOption>(['klarna', 'riverty', 'in3', 'pay_later_30', 'pay_in_3', 'financing']);

export function methodQuestion(path: string): Question {
  return {
    type: 'choice',
    instructions: `\`mail\` is a shop's order confirmation (redacted). How did the buyer pay for the order at \`${path}\` (shop and total in euros)? Judge only by what \`mail.text\` and \`mail.subject\` state.`,
    criteria: {
      ideal: { what: 'Paid at once by iDEAL or bank transfer.', examples: ['Betaalmethode: iDEAL'] },
      card: { what: 'Paid at once by debit or credit card, Apple Pay or Google Pay.', examples: ['Betaald met Visa', 'Mastercard eindigend op'] },
      paypal: { what: 'Paid with PayPal.', not_for: 'PayPal Pay in 3 (pay_in_3)' },
      klarna: { what: 'Klarna: pay later, pay in 3 or financing through Klarna.', examples: ['Achteraf betalen met Klarna'] },
      riverty: { what: 'Riverty or AfterPay: pay later through Riverty.', examples: ['Achteraf betalen via Riverty', 'AfterPay'] },
      in3: { what: 'in3: pay in three instalments through in3.', examples: ['Betaal in 3 termijnen met in3'] },
      giftcard: { what: 'Paid with a gift card or voucher.', examples: ['Cadeaukaart'] },
      pay_later_30: { what: 'Pay later within a set time through another provider or the shop itself.', not_for: 'Klarna (klarna); Riverty or AfterPay (riverty)', examples: ['Billink', 'Achteraf betalen binnen 14 dagen'] },
      pay_in_3: { what: 'Pay in instalments through another provider.', not_for: 'Klarna (klarna); in3 (in3)', examples: ['PayPal Pay in 3'] },
      financing: { what: 'Paid over months with a shop credit or financing plan.', examples: ['Wehkamp-krediet', 'Gespreid betalen'] },
      unknown: 'The mail does not say how the order was paid.',
    },
  };
}

// ─── M4 · Refund mail without an order number ───
// State: { refund: { merchant, total, date, items } }; the options are the live purchases of the last 60 days, each
// described by merchant, date, total and item names, plus `none`. The refund arithmetic stays in match.ts.

export const REFUND_MATCH_VERSION = 'refundMatch.jev@v1';
export const REFUND_WINDOW_DAYS = 60;
/** A Choice holds at most 255 options: the newest 254 purchases and `none`. */
export const MAX_REFUND_OPTIONS = 254;
export const NO_PURCHASE = 'none';

export interface PurchaseOption { merchant: string; date: string; total: number; items: string[] }

export function refundQuestion(options: Record<string, PurchaseOption>): Question {
  return {
    type: 'choice',
    instructions: 'A shop mailed that it refunded money: `refund` (shop, amount in euros, date and item names). Which earlier purchase of the account holder is refunded, fully or in part?',
    criteria: { ...options, [NO_PURCHASE]: 'None of these purchases: another shop, another order, or not enough to tell.' },
  };
}
