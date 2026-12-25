import { parseAmount } from '@/lib/parseAmount';
import type { Offer, Quote } from './priceTypes';

// Shops write "1.99", "1,99", "1.299,00" and "1,299.00". One mark with exactly three digits after it groups thousands, whichever mark it
// is: a shop price has no three decimals. "0.999" shows otherwise, so that is in doubt, and a wrong amount makes a wrong cheapest shop.
// After an amount no other number may follow: "1 299,00" is not 1, and in "4,49 350 gram" it is not said what 4,49 buys.
const AMOUNT = String.raw`(\d+(?:[.,]\d+)*)(?!\d|[.,]\d|\s\d)`;
const cents = (s: string): number | null => (/^0[.,]\d{3}$/.test(s) ? null : parseAmount(s, s.includes('.') && !s.includes(',') ? 'nl' : 'en'));
// the group size is a whole number on its own, and no price: "5,99 voor €4,99" (a was-price) is not "99 for €4,99", nor "van €12 voor €9" 12 for € 9
const X_FOR_Y = new RegExp(String.raw`(?:^|[^\d.,])(?<!\bvan\s*€?\s*|€\s*)(\d{1,2})\s*voor\s*€?\s*${AMOUNT}`);
const FIXED = new RegExp(String.raw`^(?:nu|voor)\s*€?\s*${AMOUNT}`);
const PER_UNIT = /\bper\s*(?:\d+(?:[.,]\d+)?\s*)?(?:g|gr|gram|kg|kilo|ml|cl|l|ltr|liter)\b/; // "voor 1,29 per 100 gram": not what a pack costs

// Dutch store offer text -> a structured Offer; anything unrecognised, or with an amount in doubt, stays 'unknown' (shown, never counted).
export function parseOffer(text: string, validFrom: string | null, validUntil: string | null): Offer {
  const t = text.trim().toLowerCase();
  const base = { validFrom, validUntil, text };
  const unknown: Offer = { kind: 'unknown', ...base };
  let m: RegExpMatchArray | null;
  if ((m = t.match(/(\d+(?:[.,]\d+)?)\s*%\s*korting/))) return { kind: 'percent', percent: parseFloat(m[1].replace(',', '.')), ...base };
  if ((m = t.match(/^-\s*(\d+(?:[.,]\d+)?)\s*%$/))) return { kind: 'percent', percent: parseFloat(m[1].replace(',', '.')), ...base };
  if (!PER_UNIT.test(t) && (m = t.match(X_FOR_Y))) { const yCents = cents(m[2]); return yCents == null ? unknown : { kind: 'x_for_y', x: +m[1], yCents, ...base }; }
  if (/2e\s+halve\s+prijs/.test(t)) return { kind: 'nth_half', ...base };
  if ((m = t.match(/(\d+)\s*\+\s*(\d+)\s*gratis/))) return { kind: 'n_plus_m', n: +m[1], m: +m[2], ...base };
  if (!PER_UNIT.test(t) && (m = t.match(FIXED))) { const priceCents = cents(m[1]); return priceCents == null ? unknown : { kind: 'fixed_price', priceCents, ...base }; }
  return unknown;
}

/** The day a list's offers are judged on: its shopping day, or today when that has passed. */
export const buyingDay = (shoppingDay: string | null | undefined, today: string): string => (shoppingDay && shoppingDay > today ? shoppingDay : today);

interface PricedItem { cents: number; offerApplied: boolean; offerIgnored?: 'expired' | 'qty' | 'unknown' }

// Cents for the whole quantity. A kg/l item against a pack of the same unit is priced by weight: its quantity is that many
// (fractional) packs, so every offer below works on the same base. Anything else is per pack.
export function priceFor(q: Quote, quantity: number, shoppingDay: string, itemUnit: Quote['unit'] = null): PricedItem {
  const qty = (itemUnit === 'kg' || itemUnit === 'l') && q.unit === itemUnit && q.sizeNorm != null && q.sizeNorm > 0 ? quantity / q.sizeNorm : quantity;
  const unit = q.priceCents;
  const full = Math.round(unit * qty);
  const o = q.offer;
  if (!o) return { cents: full, offerApplied: false };
  if ((o.validUntil && o.validUntil < shoppingDay) || (o.validFrom && o.validFrom > shoppingDay)) return { cents: full, offerApplied: false, offerIgnored: 'expired' };
  let out: number | null = null; // null = the quantity is below what the offer needs
  switch (o.kind) {
    case 'percent': out = Math.round((full * (100 - (o.percent ?? 0))) / 100); break;
    case 'fixed_price': out = Math.round((o.priceCents ?? unit) * qty); break;
    case 'x_for_y': {
      const x = o.x ?? 0, g = x > 0 ? Math.floor(qty / x) : 0;
      if (g > 0) out = g * (o.yCents ?? 0) + Math.round(unit * (qty - g * x));
      break;
    }
    case 'nth_half': {
      const pairs = Math.floor(qty / 2);
      // every second unit at half price; the discount rounds down in cents, so an odd price charges the extra cent (199 x2 = 199 + 100)
      if (pairs > 0) out = full - pairs * Math.floor(unit / 2);
      break;
    }
    case 'n_plus_m': {
      const n = o.n ?? 0, grp = n + (o.m ?? 0), g = grp > 0 ? Math.floor(qty / grp) : 0;
      if (g > 0) out = g * n * unit + Math.round(unit * (qty - g * grp));
      break;
    }
    default: return { cents: full, offerApplied: false, offerIgnored: 'unknown' };
  }
  if (out === null) return { cents: full, offerApplied: false, offerIgnored: 'qty' };
  // an offer never makes the item dearer (a mis-parsed or odd text): then it simply is not applied
  return out < full ? { cents: out, offerApplied: true } : { cents: full, offerApplied: false };
}
