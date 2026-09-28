// Payment services that appear on the bank row instead of the shop (Phase 6c, phone spec §25.4). Pure — shared by
// the mail matcher and the store identity (src/services/stores), so a shop is never merged into "Mollie".
export const INTERMEDIARIES: RegExp[] = [/mollie/i, /adyen/i, /buckaroo/i, /pay\.?nl/i, /paypal/i, /stripe/i, /multisafepay/i, /sisow/i, /ingenico|worldline/i];

/** The bank counterparty (or, without one, the description) is a payment service, not the shop. */
export function isIntermediary(counterparty: string, description: string): boolean {
  const who = counterparty.trim() || description;
  return INTERMEDIARIES.some((r) => r.test(who));
}
