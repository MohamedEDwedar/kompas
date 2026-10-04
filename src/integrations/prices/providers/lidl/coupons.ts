import { z } from 'zod';
import { parseOffer } from '@/engine/offers';
import { amsterdamDay } from '@/lib/dateMath';
import { lidlGet, type LidlConfig } from '../../../receipts/providers/lidl/client';
import type { Offer } from '../../types';
import { words } from '../checkjebon/parse';

// Lidl Plus promotionslist v2, recorded live on 4 Oct 2026 (docs/stores.md, Prices): coupons and deals, no prices.
const COUPONS = 'https://coupons.lidlplus.com/app/api/v2/promotionslist';
const str = z.string().nullish();
const Promo = z.object({
  title: z.string(), type: str, isActivated: z.boolean().nullish(), isHappyHour: z.boolean().nullish(),
  discount: z.object({ title: str, description: str }).nullish(),
  validity: z.object({ start: str, end: str }).nullish(),
}).passthrough();
const Reply = z.object({ sections: z.array(z.object({ name: z.string(), promotions: z.array(z.unknown()) }).passthrough()) }).passthrough();

export interface Coupon { words: string[]; offer: Offer }

const SECTIONS = ['AllStores', 'OtherStores']; // OnlineShop is for lidl.nl only
const CONDITION = /minimale|minimum|besteding/i; // "Bij een minimale besteding van €25,-"
const day = (iso?: string | null) => (iso ? amsterdamDay(new Date(iso)) : null);

/** The coupons that are a plain percent or price off one product; conditional ones, short happy hours and unreadable texts are dropped. */
export function parseCoupons(body: unknown): Coupon[] {
  const out: Coupon[] = [];
  for (const s of Reply.parse(body).sections.filter((x) => SECTIONS.includes(x.name))) {
    for (const raw of s.promotions) {
      const p = Promo.safeParse(raw);
      if (!p.success || !p.data.discount?.title) continue;
      const { discount, validity } = p.data;
      if (CONDITION.test(discount.description ?? '')) continue;
      if (p.data.isHappyHour && (!validity?.start || !validity.end || Date.parse(validity.end) - Date.parse(validity.start) < 86_400_000)) continue;
      const o = parseOffer(`${discount.title} ${discount.description ?? ''}`.trim(), day(validity?.start), day(validity?.end));
      if (o.kind === 'unknown') continue;
      // text stays the coupon's own wording; the UI words "coupon" and "activate" itself. Only an AssignablePromotion needs switching on.
      const activated = p.data.type !== 'AssignablePromotion' || !!p.data.isActivated;
      out.push({ words: words(p.data.title), offer: { ...o, coupon: { source: 'lidl-plus', activated } } });
    }
  }
  return out;
}

/** A 401 is the keeper's cue to refresh. */
export async function downloadCoupons(c: LidlConfig, token: string, f: typeof fetch): Promise<Coupon[]> {
  return parseCoupons(await lidlGet<unknown>(c, token, COUPONS, f, { Country: c.country }));
}
