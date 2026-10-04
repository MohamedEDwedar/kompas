import { z } from 'zod';
import { words } from '../checkjebon/parse';
import { PriceRateLimited, PriceSourceUnavailable, type Offer, type Quote } from '../../types';
import { parseSize, resolveDays, wordsMatch } from '../common';

// Recorded live on 4 Oct 2026 (docs/stores.md, Prices): the public lidl.nl search, prices in euros, no login.
const SEARCH = 'https://www.lidl.nl/q/api/search';
const str = z.string().nullish();
const Block = z.object({
  price: z.number().nullish(), oldPrice: z.number().nullish(),
  packaging: z.object({ text: str }).passthrough().nullish(),
  discount: z.object({ discountText: str }).passthrough().nullish(),
}).passthrough();
const Item = z.object({
  gridbox: z.object({ data: z.object({
    fullTitle: z.string(), price: Block.nullish(),
    lidlPlus: z.array(z.object({ price: Block.nullish() }).passthrough()).nullish(), // the member price block
    stockAvailability: z.object({ badgeInfo: z.object({ badges: z.array(z.object({ text: str }).passthrough()).nullish() }).nullish() }).passthrough().nullish(),
  }).passthrough() }).passthrough(),
});
const Reply = z.object({ items: z.array(z.unknown()) }).passthrough();

const DEAL = /%|actie|voordeel|korting|gratis/i; // other texts ("Elders €2.79", "12-pack") are no offer
// "Alleen in de winkel vanaf 05/10 - 11/10" is this week's in-store deal, "Alleen in de winkel 30/09 - 07/10" an earlier one; "Leverbaar" and
// "Ook in de winkel ..." are the online shop (non-food).
const IN_STORE = /^alleen in de winkel/i;
const RANGE = /(\d{1,2})\/(\d{1,2})\s*-\s*(\d{1,2})\/(\d{1,2})/;

/** Only the query words go out; no login. 429 and the rest map to the price errors. */
export async function searchSite(text: string, store: string, f: typeof fetch, now: Date): Promise<Quote[]> {
  let r: Response;
  try { r = await f(`${SEARCH}?q=${encodeURIComponent(text)}&fetchsize=12&locale=nl_NL&assortment=NL&version=v2.0.0`, { headers: { Accept: 'application/mindshift.search+json;version=2, application/json;q=0.9' } }); }
  catch { throw new PriceSourceUnavailable('network'); }
  if (r.status === 429) { const s = parseFloat(r.headers.get('retry-after') ?? ''); throw new PriceRateLimited(Number.isFinite(s) ? s * 1000 : undefined); }
  if (!r.ok) throw new PriceSourceUnavailable(`HTTP ${r.status}`);
  let body: z.infer<typeof Reply>;
  try { body = Reply.parse(await r.json()); } catch { throw new PriceSourceUnavailable('unexpected reply'); }
  const want = words(text);
  const out: Quote[] = [];
  for (const raw of body.items) {
    const it = Item.safeParse(raw);
    if (!it.success) continue; // an item in a shape we do not know is skipped, not a failure
    const d = it.data.gridbox.data;
    const badge = d.stockAvailability?.badgeInfo?.badges?.[0]?.text?.trim() ?? '';
    if (!IN_STORE.test(badge) || !wordsMatch(want, words(d.fullTitle))) continue;
    // the owner is a Lidl Plus member: a product that only carries a member price block is priced from it
    const main = (d.price?.price ?? 0) > 0 ? d.price! : null;
    const plus = main ? null : d.lidlPlus?.map((x) => x.price).find((b) => (b?.price ?? 0) > 0) ?? null;
    const block = main ?? plus;
    if (!block) continue;
    const shown = block.price!, regular = (block.oldPrice ?? 0) > shown ? block.oldPrice! : null;
    const dealText = block.discount?.discountText?.trim() || null;
    const m = RANGE.exec(badge);
    const { from, until } = m ? resolveDays({ d: +m[1], m: +m[2] }, { d: +m[3], m: +m[4] }, now) : { from: null, until: null };
    const base = { validFrom: from, validUntil: until };
    // The site shows the price after the deal; with a regular price the deal is a fixed price on it (priceFor applies it), so a
    // percent text is never taken off an already reduced price. "tot -23%" (prices vary) keeps the lowest shown price and the text.
    let price = shown, offer: Offer | undefined;
    if (dealText && /^tot\b/i.test(dealText)) offer = { kind: 'unknown', text: dealText, ...base };
    else if (regular) {
      price = regular;
      offer = { kind: 'fixed_price', priceCents: Math.round(shown * 100), text: plus ? (dealText ? `${dealText} met Lidl Plus` : 'Lidl Plus') : dealText ?? '', ...base };
    } else if (plus) offer = { kind: 'unknown', text: 'Lidl Plus', ...base };
    else if (dealText && DEAL.test(dealText)) offer = { kind: 'unknown', text: dealText, ...base };
    const priceCents = Math.round(price * 100);
    const { sizeNorm, unit } = parseSize(block.packaging?.text);
    out.push({ store, title: d.fullTitle, sizeNorm, unit, priceCents, unitPriceCents: sizeNorm ? Math.round(priceCents / sizeNorm) : null, ...(offer ? { offer } : {}), kind: 'app', sourceId: 'lidl', fetchedAt: now.toISOString() });
  }
  return out;
}
