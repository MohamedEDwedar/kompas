import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import type { ReceiptSource } from '../source';
import { createTokenKeeper, type SecretStore } from '../storeAuth';
import { getOrder, jumboLogin, listOrders } from './client';
import { normaliseJumbo } from './normalise';

// Phase 9 (phone spec §9.4): Jumbo online orders as a receipt source. The password goes to Jumbo once, in the
// login form, and is never stored; the token is kept like the other stores' refresh tokens.
export interface JumboDeps { fetch: typeof fetch; secrets: SecretStore; db: () => Db }
const defaults = (): JumboDeps => ({ fetch: (...a) => fetch(...a), secrets: { get: getSecret, set: setSecret, del: deleteSecret }, db: getDb });
const DAY_S = 86_400;

export function createJumboSource(deps: JumboDeps = defaults()): ReceiptSource {
  // No refresh: "refreshing" hands back the same token, so a second refusal logs the owner out.
  const keeper = createTokenKeeper({ sourceId: 'jumbo', secretKey: 'jumbo.token', secrets: deps.secrets, db: deps.db, refresh: async (token) => ({ accessToken: token, refreshToken: token, expiresIn: DAY_S }) });
  return {
    id: 'jumbo', displayName: 'Jumbo', auth: 'credentials', merchantAliases: ['jumbo', 'jumbo supermarkten'],
    async login(ctx) {
      if (!ctx.askCredentials) throw new Error('jumbo: no credentials form');
      const { username, password } = await ctx.askCredentials({ title: 'Jumbo' });
      const token = await jumboLogin(username.trim(), password, deps.fetch);
      await keeper.save({ accessToken: token, refreshToken: token, expiresIn: DAY_S });
    },
    logout: () => keeper.forget(),
    health: (db) => keeper.health(db),
    listReceipts: (since) => keeper.withAccess((tok) => listOrders(tok, since, deps.fetch)),
    getReceipt: async (id) => { const order = await keeper.withAccess((tok) => getOrder(tok, id, deps.fetch)); return { ...normaliseJumbo(order), raw: JSON.stringify(order) }; },
  };
}

export const jumboSource = createJumboSource();
