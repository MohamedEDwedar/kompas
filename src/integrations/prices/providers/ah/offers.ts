import { parseOffer } from '@/engine/offers';
import type { Offer } from '../../types';

export interface AhBonus { bonusMechanism?: string | null; bonusStartDate?: string | null; bonusEndDate?: string | null; bonusPrice?: number | null }

const day = (s?: string | null) => (s ? s.slice(0, 10) : null);

// Structured fields first (a Bonus price), the offer text is always kept; an unreadable text stays 'unknown'.
export function ahOffer(p: AhBonus): Offer | undefined {
  const text = p.bonusMechanism?.trim() ?? '';
  const from = day(p.bonusStartDate), until = day(p.bonusEndDate);
  const parsed = text ? parseOffer(text, from, until) : null;
  if (typeof p.bonusPrice === 'number' && p.bonusPrice > 0 && (!parsed || parsed.kind === 'unknown')) {
    return { kind: 'fixed_price', priceCents: Math.round(p.bonusPrice * 100), validFrom: from, validUntil: until, text: text || `nu € ${p.bonusPrice.toFixed(2).replace('.', ',')}` };
  }
  return parsed ?? undefined;
}
