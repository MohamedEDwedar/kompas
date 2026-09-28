import cfg from '../../../config/typesafe.json';
import type { Question } from '@/integrations/typesafe/client';

// M6 (Jev everywhere, spec §3): the TypeSafe Jev questions for sender discovery, and every threshold their answers are
// judged by. Headers only, and only with the mail check on (the owner's consent for mail to go to TypeSafe). The
// keyword rules (senders.ts DISCOVERY_KEYWORDS) still pick the candidates; Jev drops the ones that are not
// transactional and names the kind. Instructions are English; the subjects stay as received, redacted.
//
// State per unknown sender (`state.s<n>`): { domain, name, subjects } — the sender's domain (never the address), the
// name Kompas would show, and up to three redacted subjects, newest first.

/** Proposed from BAND_CHECK (every proposal is the owner's to confirm); the kindHint set from BAND_ACT. */
export const BAND_ACT: number = cfg.bands.act;
export const BAND_CHECK: number = cfg.bands.check;

export const SENDER_DISCOVERY_VERSION = 'senderDiscovery.jev@v1';
export const SUBJECTS_SHOWN = 3;

export function transactionalQuestion(path: string): Question {
  return {
    type: 'noul',
    instructions: `\`${path}\` is an unknown sender in the recipient's mailbox: its domain, its name and the subjects of its recent mails. Does it send transactional mail about the recipient's own order, payment or bill?`,
    criteria: {
      true: 'Order confirmations, receipts, invoices, payment plans or payment confirmations for something the recipient bought or owes.',
      false: 'Newsletters, offers, advertising, surveys, news or personal mail, even when a subject mentions orders or delivery.',
    },
  };
}

/** The kindHint options (mail_senders.kind_hint) and `none`. */
export const KIND_HINTS = ['purchase', 'invoice', 'bnpl', 'receipt'] as const;

export function kindHintQuestion(path: string): Question {
  return {
    type: 'choice',
    instructions: `Which kind of transactional mail does the sender at \`${path}\` mostly send?`,
    criteria: {
      purchase: { what: 'Order confirmations from a shop.', examples: ['Bedankt voor je bestelling', 'Orderbevestiging'] },
      invoice: { what: 'Bills or statements for a subscription, utility or service.', examples: ['Je factuur van oktober', 'Uw jaarafrekening'] },
      bnpl: { what: 'Buy-now-pay-later plans, instalments and reminders.', examples: ['Je Klarna-betaling vervalt', 'Betaal in 3 delen'] },
      receipt: { what: 'Receipts for payments made in a shop or app.', examples: ['Je kassabon', 'Betaalbewijs'] },
      none: 'None of these, or not transactional.',
    },
  };
}
