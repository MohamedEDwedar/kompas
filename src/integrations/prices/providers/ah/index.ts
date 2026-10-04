import { sharedAhKeeper, type AhKeeper } from '../../../receipts/providers/ah';
import { NotLoggedIn } from '../../../receipts/source';
import { StoreHttpError } from '../../../receipts/storeAuth';
import { PriceNotLoggedIn, PriceSourceUnavailable, type PriceSource } from '../../types';
import { searchAh } from './search';

type Keeper = Pick<AhKeeper, 'withAccess'>;

// One login and ONE token keeper serve receipts and prices (AH rotates refresh tokens; a second keeper would sign the owner out).
export function createAhPriceSource(deps: { keeper?: Keeper } = {}): PriceSource {
  const keeper = deps.keeper ?? sharedAhKeeper();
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
