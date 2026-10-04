import { AH_HEADERS } from '../../../receipts/providers/ah/client';
import { PriceRateLimited, PriceSourceUnavailable, type PriceSource } from '../../types';
import { searchAh } from './search';

const TOKEN_URL = 'https://api.ah.nl/mobile-auth/v1/auth/token/anonymous';
type Token = { value: string; until: number };

// Prices use AH's anonymous app token, not the owner's login: AH rotates the owner's refresh token (the receipts keeper owns
// it) and a price needs no account. The token lives in memory until expires_in; the in-flight request is shared.
export function createAhPriceSource(): PriceSource {
  let token: Promise<Token> | null = null;
  const fetchToken = (f: typeof fetch, now: Date): Promise<Token> => {
    const p = (async () => {
      let r: Response;
      try { r = await f(TOKEN_URL, { method: 'POST', headers: AH_HEADERS, body: JSON.stringify({ clientId: 'appie-ios' }) }); }
      catch { throw new PriceSourceUnavailable('network'); }
      if (r.status === 429) throw new PriceRateLimited();
      if (!r.ok) throw new PriceSourceUnavailable(`HTTP ${r.status}`);
      const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
      if (!j?.access_token) throw new PriceSourceUnavailable('unexpected reply');
      return { value: j.access_token, until: now.getTime() + Math.max(0, (j.expires_in ?? 0) - 60) * 1000 };
    })();
    token = p;
    p.catch(() => { if (token === p) token = null; }); // a failed token is not remembered
    return p;
  };
  const current = async (f: typeof fetch, now: Date) => {
    const t = token ? await token : null;
    return t && t.until > now.getTime() ? t : fetchToken(f, now);
  };
  return {
    id: 'ah', kind: 'app', stores: ['ah'],
    async search(q, store, d) {
      const first = await searchAh((await current(d.fetch, d.now)).value, q.text, store, d.fetch, d.now);
      if (first !== 'unauthorized') return first;
      const second = await searchAh((await fetchToken(d.fetch, d.now)).value, q.text, store, d.fetch, d.now);
      if (second === 'unauthorized') throw new PriceSourceUnavailable('HTTP 401');
      return second;
    },
  };
}

export const source = createAhPriceSource();
