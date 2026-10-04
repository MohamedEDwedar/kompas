import type { Offer } from '@/engine/priceTypes';
import type { Lang } from '@/state/session';
import { couponWords } from '@/integrations/prices/chains';
import { tr, trStored } from '@/i18n';

/** The words of an offer chip: the store's own text as written (its wording, never translated), or "Store deal" when it gave none;
 * a coupon adds our wording for its source (config), and says to activate it in the app while it is not. */
export function offerParts(o: Offer, lang: Lang): string[] {
  const parts = [o.text.trim() ? trStored(o.text, lang) : tr('Store deal', lang)];
  const w = o.coupon && couponWords(o.coupon.source);
  if (w) {
    parts.push(tr(w.label, lang));
    if (!o.coupon!.activated) parts.push(tr(w.activate, lang));
  }
  return parts;
}
