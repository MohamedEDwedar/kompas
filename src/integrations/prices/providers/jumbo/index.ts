import { z } from 'zod';
import { parseOffer } from '@/engine/offers';
import { BridgeUnavailable, jumboBridge } from '../../../receipts/providers/jumbo/bridge';
import { PriceRateLimited, PriceSourceUnavailable, type Offer, type PriceSource, type Quote } from '../../types';
import { monthOf, productSize, resolveDays, type Md } from '../common';
import { HEADERS, searchPath } from './queries';

interface Bridge { get(path: string, headers: Record<string, string>): Promise<{ status: number; body: string }> }

// Recorded live on 4 Oct 2026 (docs/stores.md, Prices): prices in CENTS, promotion dates without a year.
const Md = z.object({ date: z.number(), monthShort: z.string() }).nullish();
const Product = z.object({
  title: z.string(), subtitle: z.string().nullish(), sponsored: z.boolean().nullish(),
  availability: z.object({ isAvailable: z.boolean().nullish() }).nullish(),
  price: z.object({ price: z.number(), promoPrice: z.number().nullish() }),
  promotions: z.array(z.object({ tags: z.array(z.object({ text: z.string().nullish() })).nullish(), start: Md, end: Md })).nullish(),
}).passthrough();
const Reply = z.object({ data: z.object({ searchProducts: z.object({ products: z.array(z.unknown()) }) }) });

const md = (v?: { date: number; monthShort: string } | null): Md | null => { const m = v ? monthOf(v.monthShort) : null; return v && m ? { d: v.date, m } : null; };
const MAX = 10; // relevance order, like AH's size=10: every kept quote can become an equivalence question
const delivery = /bezorg/i; // "€ 1,50 bezorgkorting", "Gratis bezorging": a web-shop deal, not an offer in a shop

function offerOf(p: z.infer<typeof Product>, now: Date): Offer | undefined {
  const promo = p.promotions?.find((x) => { const t = x.tags?.[0]?.text?.trim(); return t && !delivery.test(t); });
  const text = promo?.tags?.[0]?.text?.trim();
  const promoPrice = p.price.promoPrice;
  const parsed = promo && text ? (() => { const { from, until } = resolveDays(md(promo.start), md(promo.end), now); return parseOffer(text, from, until); })() : undefined;
  if (parsed && (parsed.kind !== 'unknown' || !promoPrice)) return parsed;
  // the shop already shows a lower price but its text is unreadable: that price is the deal (the regular price stays on the quote)
  return promoPrice && promoPrice > 0 && promoPrice < p.price.price ? { kind: 'fixed_price', priceCents: Math.round(promoPrice), validFrom: parsed?.validFrom ?? null, validUntil: parsed?.validUntil ?? null, text: text ?? '' } : undefined;
}

export function createJumboPriceSource(deps: { bridge?: Bridge } = {}): PriceSource {
  const bridge = deps.bridge ?? jumboBridge;
  return {
    id: 'jumbo', kind: 'app', stores: ['jumbo'],
    async search(q, store, d) {
      let r: { status: number; body: string };
      try { r = await bridge.get(searchPath(q.text), HEADERS); }
      catch (e) {
        if (e instanceof BridgeUnavailable) throw new PriceSourceUnavailable('open the Jumbo sign-in once');
        throw new PriceSourceUnavailable('network');
      }
      if (r.status === 429) throw new PriceRateLimited();
      if (r.status < 200 || r.status >= 300) throw new PriceSourceUnavailable(`HTTP ${r.status}`); // 403 is Akamai
      let body: z.infer<typeof Reply>;
      try { body = Reply.parse(JSON.parse(r.body)); } catch { throw new PriceSourceUnavailable('unexpected reply'); } // HTML, or an errors-only body
      const out: Quote[] = [];
      for (const raw of body.data.searchProducts.products) {
        const p = Product.safeParse(raw);
        if (!p.success || p.data.sponsored || p.data.availability?.isAvailable === false || !(p.data.price.price > 0)) continue;
        const { sizeNorm, unit } = productSize(p.data.title, p.data.subtitle);
        const price = Math.round(p.data.price.price);
        const offer = offerOf(p.data, d.now);
        out.push({ store, title: p.data.title, sizeNorm, unit, priceCents: price, unitPriceCents: sizeNorm ? Math.round(price / sizeNorm) : null, ...(offer ? { offer } : {}), kind: 'app', sourceId: 'jumbo', fetchedAt: d.now.toISOString() });
        if (out.length === MAX) break;
      }
      return out;
    },
  };
}

export const source = createJumboPriceSource();
