import type { Offer } from '@/engine/priceTypes';
import type { Lang } from '@/state/session';
import { tr, trStored } from '@/i18n';

/** The words of an offer chip: the store's own text as written (its wording, never translated), or "Store deal" when it gave none;
 * a coupon adds our "Lidl Plus coupon", and says to activate it in the app while it is not. */
export function offerParts(o: Offer, lang: Lang): string[] {
  const parts = [o.text.trim() ? trStored(o.text, lang) : tr('Store deal', lang)];
  if (o.coupon) {
    parts.push(tr('Lidl Plus coupon', lang));
    if (!o.coupon.activated) parts.push(tr('Activate it in the Lidl Plus app', lang));
  }
  return parts;
}
