import { getDb } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { lidlConfig } from '../../../receipts/providers/lidl/client';
import { sharedLidlKeeper, type LidlKeeper } from '../../../receipts/providers/lidl';
import { words } from '../checkjebon/parse';
import { wordsMatch } from '../common';
import type { PriceSource, Quote } from '../../types';
import { downloadCoupons, type Coupon } from './coupons';
import { searchSite } from './site';

type Keeper = Pick<LidlKeeper, 'withAccess'>;
const appVersion = () => getSetting<string>(getDb(), 'lidl.appVersion');

// Prices come from the public lidl.nl search (no login). The owner's Lidl Plus coupons come through the ONE token keeper shared with the
// receipts (Lidl rotates refresh tokens); without a login, or when the coupons fail, the prices still answer.
export function createLidlPriceSource(deps: { keeper?: Keeper; appVersion?: () => Promise<string | null> } = {}): PriceSource {
  const keeper = deps.keeper ?? sharedLidlKeeper();
  // The coupons stay in memory for the process, keyed by day; a failed download is not remembered.
  let cache: { day: string; coupons: Promise<Coupon[]> } | null = null;
  const couponsFor = async (f: typeof fetch, now: Date): Promise<Coupon[]> => {
    const today = now.toISOString().slice(0, 10);
    if (cache?.day !== today) {
      const coupons = keeper.withAccess(async (tok) => downloadCoupons(lidlConfig({ appVersion: await (deps.appVersion ?? appVersion)() }), tok, f));
      cache = { day: today, coupons };
      coupons.catch(() => { if (cache?.coupons === coupons) cache = null; });
    }
    try { return await cache.coupons; } catch { return []; } // not logged in, a refused or unreadable download: no coupons
  };
  return {
    id: 'lidl', kind: 'app', stores: ['lidl'],
    async search(q, store, d) {
      const quotes = await searchSite(q.text, store, d.fetch, d.now);
      if (!quotes.length) return quotes;
      const coupons = await couponsFor(d.fetch, d.now);
      // a quote that already shows a deal keeps it: its price is the reduced one
      return quotes.map((x): Quote => {
        if (x.offer) return x;
        const t = words(x.title);
        const c = coupons.find((k) => wordsMatch(k.words, t));
        return c ? { ...x, offer: c.offer } : x;
      });
    },
  };
}

export const source = createLidlPriceSource();
