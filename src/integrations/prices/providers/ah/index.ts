import { getDb } from '@/data/db';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import { refreshTokens } from '../../../receipts/providers/ah/client';
import { NotLoggedIn } from '../../../receipts/source';
import { StoreHttpError, createTokenKeeper } from '../../../receipts/storeAuth';
import { PriceNotLoggedIn, PriceSourceUnavailable, type PriceSource } from '../../types';
import { searchAh } from './search';

type Keeper = Pick<ReturnType<typeof createTokenKeeper>, 'withAccess'>;

// One login serves receipts and prices: the same source id and SecureStore keys as the receipt adapter.
export function createAhPriceSource(deps: { fetch?: typeof fetch; keeper?: Keeper } = {}): PriceSource {
  const f: typeof fetch = deps.fetch ?? ((...a) => fetch(...a));
  const keeper = deps.keeper ?? createTokenKeeper({ sourceId: 'ah', persistAccess: true, secrets: { get: getSecret, set: setSecret, del: deleteSecret }, db: getDb, refresh: (rt) => refreshTokens(rt, f) });
  return {
    id: 'ah', kind: 'app', stores: ['ah'],
    async search(q, store, d) {
      try {
        return await keeper.withAccess((tok) => searchAh(tok, q.text, store, d.fetch, d.now));
      } catch (e) {
        if (e instanceof NotLoggedIn) throw new PriceNotLoggedIn('ah');
        if (e instanceof StoreHttpError) throw new PriceSourceUnavailable(`HTTP ${e.status}`);
        if (e instanceof TypeError) throw new PriceSourceUnavailable('network');
        throw e;
      }
    },
  };
}

export const source = createAhPriceSource();
