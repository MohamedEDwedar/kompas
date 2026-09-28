import type { ChoiceQuestion, YesNoQuestion } from '@/integrations/classifier';

// M6 (Jev everywhere, spec §3): the classifier questions for sender discovery. Headers only, and only with the mail
// check on (the owner's consent for mail to go to the classifier). The keyword rules (senders.ts DISCOVERY_KEYWORDS)
// still pick the candidates; the classifier drops the ones that are not transactional and names the kind. Prompts are
// English; the subjects stay as received, redacted. Proposed from the ask band (every proposal is the owner's to
// confirm); the kindHint set from the act band (band('senderDiscovery', ...), config/classifier.json).
//
// State per unknown sender (`state.s<n>`): { domain, name, subjects } — the sender's domain (never the address), the
// name Kompas would show, and up to three redacted subjects, newest first.

export const SENDER_DISCOVERY_VERSION = 'senderDiscovery.jev@v1';
export const SUBJECTS_SHOWN = 3;

export function transactionalQuestion(path: string): YesNoQuestion {
  return {
    kind: 'yesno',
    prompt: `\`${path}\` is an unknown sender in the recipient's mailbox: its domain, its name and the subjects of its recent mails. Does it send transactional mail about the recipient's own order, payment or bill?`,
    yes: 'Order confirmations, receipts, invoices, payment plans or payment confirmations for something the recipient bought or owes.',
    no: 'Newsletters, offers, advertising, surveys, news or personal mail, even when a subject mentions orders or delivery.',
  };
}

/** The kindHint options (mail_senders.kind_hint) and `none`. */
export const KIND_HINTS = ['purchase', 'invoice', 'bnpl', 'receipt'] as const;

export function kindHintQuestion(path: string): ChoiceQuestion<(typeof KIND_HINTS)[number] | 'none'> {
  return {
    kind: 'choice',
    prompt: `Which kind of transactional mail does the sender at \`${path}\` mostly send?`,
    options: {
      purchase: { what: 'Order confirmations from a shop.', examples: ['Bedankt voor je bestelling', 'Orderbevestiging'] },
      invoice: { what: 'Bills or statements for a subscription, utility or service.', examples: ['Je factuur van oktober', 'Uw jaarafrekening'] },
      bnpl: { what: 'Buy-now-pay-later plans, instalments and reminders.', examples: ['Je Klarna-betaling vervalt', 'Betaal in 3 delen'] },
      receipt: { what: 'Receipts for payments made in a shop or app.', examples: ['Je kassabon', 'Betaalbewijs'] },
      none: 'None of these, or not transactional.',
    },
  };
}
