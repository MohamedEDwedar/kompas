import { z } from 'zod';
import { parseOffer } from '@/engine/offers';
import { AH_HEADERS } from '../../../receipts/providers/ah/client';
import type { Offer, Quote } from '../../types';
import { getJson, parseSize } from '../common';

// Recorded live on 4 Oct 2026 (docs/stores.md, Prices): prices in euros, `currentPrice` null on a multi-buy.
const SEARCH = 'https://api.ah.nl/mobile-services/product/search/v2';
const str = z.string().nullish();
const num = z.number().nullish();
const Product = z.object({
  title: z.string(), salesUnitSize: str, currentPrice: num, priceBeforeBonus: num,
  bonusMechanism: str, bonusStartDate: str, bonusEndDate: str,
  promotionType: str, discountType: str, labelType: str,
  isSponsored: z.boolean().nullish(), isVirtualBundle: z.boolean().nullish(),
}).passthrough();
const Reply = z.object({ products: z.array(z.unknown()) }).passthrough();

// AHOO / AHONLINE / ONLINE: a volume discount of the web shop only, not an offer in a shop.
const ONLINE = /^(AHOO|AHONLINE|ONLINE)$/;
const day = (s?: string | null) => (s && !s.startsWith('2999') ? s.slice(0, 10) : null); // 2999-12-31 = no end

/** Only the query words go out. A 401 is for the caller (token expired); 429 and the rest map to the price errors. */
export async function searchAh(token: string, text: string, store: string, f: typeof fetch, now: Date): Promise<Quote[] | 'unauthorized'> {
  const body = await getJson(f, `${SEARCH}?query=${encodeURIComponent(text)}&sortOn=RELEVANCE&size=10&page=0`, { headers: { ...AH_HEADERS, Authorization: `Bearer ${token}` } }, Reply, { unauthorized: true });
  if (body === 'unauthorized') return body;
  const out: Quote[] = [];
  for (const raw of body.products) {
    const p = Product.safeParse(raw);
    if (!p.success || p.data.isSponsored || p.data.isVirtualBundle) continue; // ads and pack bundles are no shelf products
    const d = p.data, regular = d.priceBeforeBonus ?? d.currentPrice ?? 0, shelf = d.currentPrice ?? regular;
    const text = d.bonusMechanism?.trim();
    const online = [d.promotionType, d.discountType, d.labelType].some((v) => !!v && ONLINE.test(v));
    // A multi-buy or percent offer is applied later (priceFor) to the regular price; only text we cannot read keeps the shelf price.
    const offer: Offer | undefined = text && !online ? parseOffer(text, day(d.bonusStartDate), day(d.bonusEndDate)) : undefined;
    const price = online ? regular : offer && offer.kind !== 'unknown' ? regular : shelf;
    const priceCents = Math.round(price * 100);
    if (!(priceCents > 0)) continue;
    const { sizeNorm, unit } = parseSize(d.salesUnitSize);
    out.push({ store, title: d.title, sizeNorm, unit, priceCents, unitPriceCents: sizeNorm ? Math.round(priceCents / sizeNorm) : null, ...(offer ? { offer } : {}), kind: 'app', sourceId: 'ah', fetchedAt: now.toISOString() });
  }
  return out;
}
