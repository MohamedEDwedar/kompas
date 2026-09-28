import type { YesNoQuestion } from '@/integrations/classifier';

// M1 (Jev everywhere, spec §3): the classifier question that tells whether a bank debit is the payment for a mail
// order. Asked only for pairs that passed today's amount (±1 cent) and date (±5 days) filters (match.ts scoreMatch),
// and not when the bank row carries the shop's own name (the fast path). The intermediary list (Mollie, Adyen…) is
// then no longer the decider: a card terminal or payment service it does not know (SumUp) is judged here. Judged by
// band('orderMatch', …): the highest answer at act (≥ 0.80) merges; the best in the ask band (0.50–0.80) sends the
// purchase to the review list; below, nothing. An answer is kept per purchase and bank row (never asked again).
//
// State per pair (`state.m<n>`): { order: { shop, date, total, items }, payment: { payee, description, amount, date } } —
// the payee withheld when it may be a private person's, one PII-stripped description, amounts in euros.

export const ORDER_MATCH_TASK = 'orderMatch';
export const ORDER_MATCH_VERSION = 'orderMatch.jev@v1';

export function orderMatchQuestion(path: string): YesNoQuestion {
  return {
    kind: 'yesno',
    prompt: `Is the bank payment at \`${path}.payment\` (payee as the bank wrote it, the bank description, amount in euros, date) the account holder's payment for the online order at \`${path}.order\` (shop, order date, total in euros, item names)?`,
    yes: 'The payee is that shop, its company, or a payment service or card terminal the shop uses (such as Mollie, Adyen, Stripe, SumUp or PayPal), and nothing in the description points to another purchase.',
    no: 'The payee is another shop, a person or a bill, or the description names another order or purchase.',
  };
}
