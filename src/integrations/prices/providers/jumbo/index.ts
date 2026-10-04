import { z } from 'zod';
import { parseOffer } from '@/engine/offers';
import { BridgeUnavailable, jumboBridge } from '../../../receipts/providers/jumbo/bridge';
import { PriceNotLoggedIn, PriceRateLimited, PriceSourceUnavailable, type Offer, type PriceSource, type Quote } from '../../types';
import { parseSize } from '../ah/search';
import { HEADERS, SEARCH_SHA, searchPath } from './queries';

interface Bridge { get(path: string, headers: Record<string, string>): Promise<{ status: number; body: string }> }

// Unverified shape (made up until Task 18's recording); only title and price (cents) are required.
const Product = z.object({
  title: z.string(), packSize: z.string().nullish(), price: z.number(),
  promotion: z.object({ text: z.string().nullish(), from: z.string().nullish(), until: z.string().nullish() }).nullish(),
}).passthrough();
const Reply = z.object({ data: z.object({ searchProducts: z.object({ products: z.array(z.unknown()) }).nullish() }).nullish() });

const offerOf = (p: z.infer<typeof Product>): Offer | undefined => {
  const t = p.promotion?.text?.trim();
  return t ? parseOffer(t, p.promotion?.from?.slice(0, 10) ?? null, p.promotion?.until?.slice(0, 10) ?? null) ?? undefined : undefined;
};

export function createJumboPriceSource(deps: { bridge?: Bridge; sha?: string | null } = {}): PriceSource {
  const bridge = deps.bridge ?? jumboBridge;
  return {
    id: 'jumbo', kind: 'app', stores: ['jumbo'],
    async search(q, store, d) {
      const sha = deps.sha === undefined ? SEARCH_SHA : deps.sha;
      if (!sha) throw new PriceSourceUnavailable('query not recorded');
      let r: { status: number; body: string };
      try { r = await bridge.get(searchPath(q.text, sha), HEADERS); }
      catch (e) {
        if (e instanceof BridgeUnavailable) throw new PriceSourceUnavailable('open the Jumbo sign-in once');
        throw new PriceSourceUnavailable('network');
      }
      if (r.status === 401 || r.status === 403) throw new PriceNotLoggedIn('jumbo');
      if (r.status === 429) throw new PriceRateLimited();
      if (r.status < 200 || r.status >= 300) throw new PriceSourceUnavailable(`HTTP ${r.status}`);
      let body: z.infer<typeof Reply>;
      try { body = Reply.parse(JSON.parse(r.body)); } catch { throw new PriceNotLoggedIn('jumbo'); } // an HTML reply is the sign-in page
      const out: Quote[] = [];
      for (const raw of body.data?.searchProducts?.products ?? []) {
        const p = Product.safeParse(raw);
        if (!p.success || !(p.data.price > 0)) continue;
        const { sizeNorm, unit } = parseSize(p.data.packSize);
        const offer = offerOf(p.data);
        out.push({ store, title: p.data.title, sizeNorm, unit, priceCents: Math.round(p.data.price), unitPriceCents: sizeNorm ? Math.round(p.data.price / sizeNorm) : null, ...(offer ? { offer } : {}), kind: 'app', sourceId: 'jumbo', fetchedAt: d.now.toISOString() });
      }
      return out;
    },
  };
}

export const source = createJumboPriceSource();
