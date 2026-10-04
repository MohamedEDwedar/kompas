import type { Offer, Quote } from './priceTypes';

const cents = (s: string) => Math.round(parseFloat(s.replace(',', '.')) * 100);

// Dutch store offer text -> a structured Offer; anything unrecognised stays 'unknown' (shown, never counted).
export function parseOffer(text: string, validFrom: string | null, validUntil: string | null): Offer {
  const t = text.trim().toLowerCase();
  const base = { validFrom, validUntil, text };
  let m: RegExpMatchArray | null;
  if ((m = t.match(/(\d+(?:[.,]\d+)?)\s*%\s*korting/))) return { kind: 'percent', percent: parseFloat(m[1].replace(',', '.')), ...base };
  if ((m = t.match(/^-\s*(\d+(?:[.,]\d+)?)\s*%$/))) return { kind: 'percent', percent: parseFloat(m[1].replace(',', '.')), ...base };
  // the group size is a whole number on its own: "5,99 voor €4,99" (a was-price) is not "99 for €4,99"
  if ((m = t.match(/(?:^|[^\d.,])(\d{1,2})\s*voor\s*€?\s*(\d+(?:[.,]\d+)?)/))) return { kind: 'x_for_y', x: +m[1], yCents: cents(m[2]), ...base };
  if (/2e\s+halve\s+prijs/.test(t)) return { kind: 'nth_half', ...base };
  if ((m = t.match(/(\d+)\s*\+\s*(\d+)\s*gratis/))) return { kind: 'n_plus_m', n: +m[1], m: +m[2], ...base };
  if ((m = t.match(/^(?:nu|voor)\s*€?\s*(\d+(?:[.,]\d+)?)/))) return { kind: 'fixed_price', priceCents: cents(m[1]), ...base };
  return { kind: 'unknown', ...base };
}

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
