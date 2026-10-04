import { parseOffer } from '@/engine/offers';
import { lidlGet, type LidlConfig } from '../../../receipts/providers/lidl/client';
import { StoreAuthError } from '../../../receipts/storeAuth';
import { PriceRateLimited, PriceSourceUnavailable, type Offer } from '../../types';
import { words } from '../checkjebon/parse';

// Unverified wire shapes (made-up until Task 18's live recording; Andre0512/lidl-plus is the lead). Parsing is tolerant:
// a row needs a title and a price, everything else is optional and an unreadable row is skipped.
const OFFERS = (c: LidlConfig) => `https://offers.lidlplus.com/api/v1/${c.country}/offers`;
const COUPONS = (c: LidlConfig) => `https://coupons.lidlplus.com/app/api/v1/${c.country}/promotionslist`;

export interface LidlDeal { title: string; words: string[]; priceCents: number; offer: Offer }

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const day = (v: unknown) => str(v)?.slice(0, 10) ?? null;
const rows = (body: unknown): Row[] => {
  const b = (body ?? {}) as Row;
  const list = b.offers ?? b.promotions ?? b.items ?? (Array.isArray(b.sections) ? (b.sections as Row[]).flatMap((s) => (Array.isArray(s.promotions) ? s.promotions : [])) : body);
  return Array.isArray(list) ? (list as Row[]).filter((r) => r && typeof r === 'object') : [];
};

export function lidlDeals(body: unknown): LidlDeal[] {
  const out: LidlDeal[] = [];
  for (const r of rows(body)) {
    const title = str(r.title) ?? str(r.name);
    const price = typeof r.price === 'number' ? r.price : parseFloat(String(r.price ?? '').replace(',', '.'));
    if (!title || !(price > 0)) continue;
    const text = str(r.discountText) ?? str(r.discount) ?? str(r.offerText) ?? '';
    const from = day(r.startDate) ?? day(r.startValidityDate), until = day(r.endDate) ?? day(r.endValidityDate);
    const offer = text ? parseOffer(text, from, until) : { kind: 'unknown' as const, validFrom: from, validUntil: until, text: 'aanbieding' };
    out.push({ title, words: words(title), priceCents: Math.round(price * 100), offer });
  }
  return out;
}

async function fetchJson(c: LidlConfig, token: string, url: string, f: typeof fetch) {
  try { return await lidlGet<unknown>(c, token, url, f); } catch (e) {
    if (e instanceof TypeError) throw new PriceSourceUnavailable('network');
    throw e;
  }
}

/** The week's offers plus the owner's coupons, one download each. A 401 is the keeper's cue to refresh; a coupons failure leaves the offers. */
export async function downloadLidlDeals(c: LidlConfig, token: string, f: typeof fetch): Promise<LidlDeal[]> {
  const deals = lidlDeals(await fetchJson(c, token, OFFERS(c), f).catch(mapHttp));
  try { deals.push(...lidlDeals(await fetchJson(c, token, COUPONS(c), f))); } catch (e) {
    if (e instanceof StoreAuthError) throw e;
  }
  return deals;
}

function mapHttp(e: unknown): never {
  if (e instanceof StoreAuthError || e instanceof PriceSourceUnavailable) throw e;
  const status = (e as { status?: number }).status;
  if (status === 429) throw new PriceRateLimited();
  if (typeof status === 'number') throw new PriceSourceUnavailable(`HTTP ${status}`);
  throw e;
}
