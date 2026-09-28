import cfg from '../../../config/typesafe.json';
import type { Question } from '@/integrations/typesafe/client';

// M5 (Jev everywhere, spec §3): the TypeSafe Jev question that links a bank debit to a parked wish when they share no
// word, and the threshold its answer is judged by. Asked only for pairs that already passed the amount (2 %) and date
// filters (engine/wishlist.ts). Instructions are English; the wish label and the payment stay as written.
//
// State per pair (`state.w<n>`): { payment: { payee, description, amount, date }, wish: { label, amount, parkedOn } } —
// the payee withheld when it may be a private person's, one PII-stripped description, amounts in euros.

/** Linked at ≥ BAND_ACT; below, the wish stays parked (asking the owner needs an Inbox question: not built yet). */
export const BAND_ACT: number = cfg.bands.act;

export const WISH_MATCH_VERSION = 'wishMatch.jev@v1';

export function wishQuestion(path: string): Question {
  return {
    type: 'noul',
    instructions: `Could the payment at \`${path}.payment\` (payee, bank description, amount in euros, date) be the purchase of the thing the account holder wished for at \`${path}.wish\` (their own words, the price they noted, the day they parked it)?`,
    criteria: {
      true: 'The payee sells or could sell that thing (a web shop, a brand store, a marketplace or a person selling it second hand), and nothing in the description points elsewhere.',
      false: 'The payee is a kind of business that does not sell it (a supermarket, a utility, a restaurant), or the description names something else.',
    },
  };
}
