import { classifierLimits, type ChoiceQuestion, type OptionSpec } from '@/integrations/classifier';

// H2 (Jev everywhere, spec §2): the classifier question that ties an invoice mail to one of the owner's fixed costs
// when neither its merchant nor its sender is a fixed cost's exact name (today's rule, match.ts applyInvoice, stays the
// fast path). The prompt is English; names stay as written. Judged by band('invoiceMatch', …) (config/classifier.json):
// act (≥ 0.80) → today's update (the 2 % rule and commitment_amount_changed); ask (0.50–0.80) → the Inbox question
// invoice_match_question before any amount changes; below, or `none`, nothing.
//
// State: { invoice: { merchant, sender (the approved sender's name), total (euros), period: { from, to } | null } }.
// Options: the active fixed costs (`c<id>`: label — withheld when it may be a private person's —, category key, amount
// in euros, cadence), the newest the provider's option cap allows, plus `none`. Only with the mail check on (consent).

export const INVOICE_MATCH_TASK = 'invoiceMatch';
export const INVOICE_MATCH_VERSION = 'invoiceMatch.jev@v1';
/** A Choice holds at most the provider's maxOptions: the fixed costs and `none`. */
export const MAX_COMMITMENT_OPTIONS = classifierLimits().maxOptions - 1;
export const NO_COMMITMENT = 'none';

export interface CommitmentOption { label: string; category: string | null; amount: number; cadence: string }

export function invoiceQuestion(costs: Record<string, CommitmentOption>): ChoiceQuestion {
  const options: Record<string, OptionSpec> = Object.fromEntries(Object.entries(costs).map(([id, c]) => [id, { facts: { ...c } }]));
  return {
    kind: 'choice',
    prompt: 'A company mailed an invoice: `invoice` (the company named in it, the sender, the total in euros and the period it covers). Which of the account holder\'s fixed costs (label, spending category, the amount they usually pay in euros and how often) does it bill?',
    options: { ...options, [NO_COMMITMENT]: 'None of these fixed costs: another company, a one-off purchase, or not enough to tell.' },
  };
}
