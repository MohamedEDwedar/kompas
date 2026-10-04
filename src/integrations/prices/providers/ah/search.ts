import { z } from 'zod';
import { AH_HEADERS } from '../../../receipts/providers/ah/client';
import { StoreAuthError } from '../../../receipts/storeAuth';
import type { Quote } from '../../types';
import { PriceRateLimited, PriceSourceUnavailable } from '../../types';
import { ahOffer } from './offers';

// Unverified shape (made-up until Task 18's live recording); every field but title and price is optional.
const GRAPHQL = 'https://api.ah.nl/graphql';
const SEARCH = `query SearchProducts($query: String!, $size: Int!) {
  productSearch(query: $query, size: $size) {
    products { id title salesUnitSize price { now { amount } } bonusMechanism bonusStartDate bonusEndDate bonusPrice }
  }
}`;
const Product = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  title: z.string(),
  salesUnitSize: z.string().nullish(),
  price: z.object({ now: z.object({ amount: z.number() }).passthrough() }).passthrough(),
  bonusMechanism: z.string().nullish(), bonusStartDate: z.string().nullish(), bonusEndDate: z.string().nullish(), bonusPrice: z.number().nullish(),
}).passthrough();
const Reply = z.object({ data: z.object({ productSearch: z.object({ products: z.array(z.unknown()) }).passthrough().nullish() }).passthrough().nullish() }).passthrough();

/** "500 g" -> 0.5 kg, "1,5 l", "250 ml", "6 stuks", "4 x 330 ml"; anything else: no size. */
export function parseSize(text?: string | null): { sizeNorm: number | null; unit: Quote['unit'] } {
  const m = text?.toLowerCase().match(/^\s*(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|gr|gram|l|liter|cl|ml|stuks?|st)\b/);
  if (!m) return { sizeNorm: null, unit: null };
  const n = (m[1] ? +m[1] : 1) * parseFloat(m[2].replace(',', '.'));
  switch (m[3]) {
    case 'kg': return { sizeNorm: n, unit: 'kg' };
    case 'g': case 'gr': case 'gram': return { sizeNorm: n / 1000, unit: 'kg' };
    case 'l': case 'liter': return { sizeNorm: n, unit: 'l' };
    case 'cl': return { sizeNorm: n / 100, unit: 'l' };
    case 'ml': return { sizeNorm: n / 1000, unit: 'l' };
    default: return { sizeNorm: n, unit: 'pc' };
  }
}

/** Only the query words go out (never ids, names or amounts). Status errors map to the price errors; a 401 is the keeper's cue to refresh. */
export async function searchAh(token: string, text: string, store: string, f: typeof fetch, now: Date): Promise<Quote[]> {
  let r: Response;
  try {
    r = await f(GRAPHQL, { method: 'POST', headers: { ...AH_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ query: SEARCH, variables: { query: text, size: 10 } }) });
  } catch { throw new PriceSourceUnavailable('network'); }
  if (r.status === 401) throw new StoreAuthError('ah');
  if (r.status === 429) { const s = parseFloat(r.headers.get('retry-after') ?? ''); throw new PriceRateLimited(Number.isFinite(s) ? s * 1000 : undefined); }
  if (!r.ok) throw new PriceSourceUnavailable(`HTTP ${r.status}`);
  let body: z.infer<typeof Reply>;
  try { body = Reply.parse(await r.json()); } catch { throw new PriceSourceUnavailable('unexpected reply'); }
  const out: Quote[] = [];
  for (const raw of body.data?.productSearch?.products ?? []) {
    const p = Product.safeParse(raw);
    if (!p.success) continue; // a product in a shape we do not know is skipped, not a failure
    const priceCents = Math.round(p.data.price.now.amount * 100);
    if (!(priceCents > 0)) continue;
    const { sizeNorm, unit } = parseSize(p.data.salesUnitSize);
    const offer = ahOffer(p.data);
    out.push({ store, title: p.data.title, sizeNorm, unit, priceCents, unitPriceCents: sizeNorm ? Math.round(priceCents / sizeNorm) : null, ...(offer ? { offer } : {}), kind: 'app', sourceId: 'ah', fetchedAt: now.toISOString() });
  }
  return out;
}
