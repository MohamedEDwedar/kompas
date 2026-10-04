import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import { pkce } from '@/integrations/oauth/pkce';
import { buildAuthUrl, parseRedirect } from '@/integrations/oauth/redirect';
import { descriptor } from './descriptor';
import type { ReceiptSource } from '../../source';
import { createTokenKeeper, loginCode } from '../../storeAuth';
import type { SecretStore } from '@/integrations/secrets/types';
import { exchangeCode, getTicket, lidlConfig, listTickets, parseEuro, refreshTokens } from './client';
import { normaliseLidl } from './normalise';

// Phase 7 (phone spec §9.2): Lidl Plus as a receipt source.
export interface LidlDeps { fetch: typeof fetch; secrets: SecretStore; db: () => Db; appVersion: () => Promise<string | null> }
const defaults = (): LidlDeps => ({
  fetch: (...a) => fetch(...a),
  secrets: { get: getSecret, set: setSecret, delete: deleteSecret },
  db: getDb,
  appVersion: () => getSetting<string>(getDb(), 'lidl.appVersion'),
});

const cfgOf = async (deps: LidlDeps) => lidlConfig({ appVersion: await deps.appVersion() });

export type LidlKeeper = ReturnType<typeof createTokenKeeper>;
export const createLidlKeeper = (deps: LidlDeps): LidlKeeper =>
  createTokenKeeper({ sourceId: 'lidl', persistAccess: true, secrets: deps.secrets, db: deps.db, refresh: async (rt) => refreshTokens(await cfgOf(deps), rt, deps.fetch) });
// Lidl rotates the refresh token on every refresh: ONE keeper per process, shared with the price adapter, or the other keeper's cached token dies.
let shared: LidlKeeper | null = null;
export const sharedLidlKeeper = (): LidlKeeper => (shared ??= createLidlKeeper(defaults()));

// No deps: the process-wide keeper. Injected deps (tests) get their own keeper unless one is passed.
export function createLidlSource(injected?: LidlDeps, keeperOverride?: LidlKeeper): ReceiptSource {
  const deps = injected ?? defaults();
  const cfg = () => cfgOf(deps);
  const keeper = keeperOverride ?? (injected ? createLidlKeeper(deps) : sharedLidlKeeper());
  return {
    id: descriptor.id, displayName: descriptor.name, auth: descriptor.auth, merchantAliases: descriptor.merchantAliases,
    async login(ctx) {
      const c = await cfg();
      const { verifier, challenge } = await pkce();
      const startUrl = buildAuthUrl(`${c.authBase}/connect/authorize`, {
        client_id: c.clientId, response_type: 'code', scope: c.scope, redirect_uri: c.redirectUri,
        code_challenge: challenge, code_challenge_method: 'S256', Country: c.country, language: `${c.language}-${c.country}`,
      });
      const redirect = await ctx.openWebView({ startUrl, redirectPrefix: c.redirectUri, title: 'Lidl Plus' });
      const code = loginCode('lidl', parseRedirect(redirect, c.redirectUri));
      await keeper.save(await exchangeCode(c, code, verifier, deps.fetch));
    },
    logout: () => keeper.forget(),
    health: (db) => keeper.health(db),
    async listReceipts(since) {
      const c = await cfg();
      const tickets = await keeper.withAccess((tok) => listTickets(c, tok, since, deps.fetch));
      return tickets.map((t) => ({ externalId: t.id, purchasedAt: t.date.slice(0, 10), totalCents: parseEuro(t.totalAmount) }));
    },
    async getReceipt(id) {
      const c = await cfg();
      const ticket = await keeper.withAccess((tok) => getTicket(c, tok, id, deps.fetch));
      return { ...normaliseLidl(ticket), raw: ticket.htmlPrintedReceipt ?? JSON.stringify(ticket) };
    },
  };
}

export const source = createLidlSource();
