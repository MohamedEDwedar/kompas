import type { YesNoQuestion } from '@/integrations/classifier';

// M5 (Jev everywhere, spec §3): the classifier question that links a bank debit to a parked wish when they share no
// word. Asked only for pairs that already passed the amount (2 %) and date filters (engine/wishlist.ts). The prompt
// is English; the wish label and the payment stay as written. Linked at the act band (band('wishMatch', ...),
// config/classifier.json); in the ask band the Inbox asks (wish_match_question, matchWishes.ts); below, it stays parked.
//
// State per pair (`state.w<n>`): { payment: { payee, description, amount, date }, wish: { label, amount, parkedOn } } —
// the payee withheld when it may be a private person's, one PII-stripped description, amounts in euros.

export const WISH_MATCH_VERSION = 'wishMatch.jev@v1';

export function wishQuestion(path: string): YesNoQuestion {
  return {
    kind: 'yesno',
    prompt: `Could the payment at \`${path}.payment\` (payee, bank description, amount in euros, date) be the purchase of the thing the account holder wished for at \`${path}.wish\` (their own words, the price they noted, the day they parked it)?`,
    yes: 'The payee sells or could sell that thing (a web shop, a brand store, a marketplace or a person selling it second hand), and nothing in the description points elsewhere.',
    no: 'The payee is a kind of business that does not sell it (a supermarket, a utility, a restaurant), or the description names something else.',
  };
}
