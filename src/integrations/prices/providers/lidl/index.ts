import { getDb } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { lidlConfig } from '../../../receipts/providers/lidl/client';
import { sharedLidlKeeper, type LidlKeeper } from '../../../receipts/providers/lidl';
import { NotLoggedIn } from '../../../receipts/source';
import { StoreHttpError } from '../../../receipts/storeAuth';
import { PriceNotLoggedIn, PriceSourceUnavailable, type PriceSource, type Quote } from '../../types';
import { words } from '../checkjebon/parse';
import { downloadLidlDeals, type LidlDeal } from './offers';

type Keeper = Pick<LidlKeeper, 'withAccess'>;
const appVersion = () => getSetting<string>(getDb(), 'lidl.appVersion');

// Offers and coupons only: a product not on offer gets no quote (the Checkjebon file supplies the regular Lidl price).
// One login and ONE token keeper serve receipts and prices (Lidl rotates refresh tokens).
export function createLidlPriceSource(deps: { keeper?: Keeper; appVersion?: () => Promise<string | null> } = {}): PriceSource {
  const keeper = deps.keeper ?? sharedLidlKeeper();
  // The week's deals stay in memory for the process, keyed by day; a failed download is not remembered.
  let cache: { day: string; deals: Promise<LidlDeal[]> } | null = null;
  return {
    id: 'lidl', kind: 'app', stores: ['lidl'],
    async search(q, store, d) {
      const today = d.now.toISOString().slice(0, 10);
      try {
        if (cache?.day !== today) {
          const c = lidlConfig({ appVersion: await (deps.appVersion ?? appVersion)() });
          const deals = keeper.withAccess((tok) => downloadLidlDeals(c, tok, d.fetch));
          cache = { day: today, deals };
          deals.catch(() => { if (cache?.deals === deals) cache = null; });
        }
        const want = words(q.text);
        const hits = (await cache.deals).filter((x) => x.words.some((w) => want.includes(w)));
        return hits.map((x): Quote => ({ store, title: x.title, sizeNorm: null, unit: null, priceCents: x.priceCents, unitPriceCents: null, offer: x.offer, kind: 'app', sourceId: 'lidl', fetchedAt: d.now.toISOString() }));
      } catch (e) {
        if (e instanceof NotLoggedIn) throw new PriceNotLoggedIn('lidl');
        if (e instanceof StoreHttpError) throw new PriceSourceUnavailable(`HTTP ${e.status}`);
        if (e instanceof TypeError) throw new PriceSourceUnavailable('network');
        throw e;
      }
    },
  };
}

export const source = createLidlPriceSource();
