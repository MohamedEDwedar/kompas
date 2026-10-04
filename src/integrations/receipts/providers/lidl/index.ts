import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import { buildAuthUrl, parseRedirect, pkce } from '../../oauth';
import type { ReceiptSource, SourceDescriptor } from '../../source';
import { createTokenKeeper, type SecretStore } from '../../storeAuth';
import { exchangeCode, getTicket, lidlConfig, listTickets, parseEuro, refreshTokens } from './client';
import { normaliseLidl } from './normalise';

// Phase 7 (phone spec §9.2): Lidl Plus as a receipt source.
export interface LidlDeps { fetch: typeof fetch; secrets: SecretStore; db: () => Db; appVersion: () => Promise<string | null> }
const defaults = (): LidlDeps => ({
  fetch: (...a) => fetch(...a),
  secrets: { get: getSecret, set: setSecret, del: deleteSecret },
  db: getDb,
  appVersion: () => getSetting<string>(getDb(), 'lidl.appVersion'),
});

export const descriptor: SourceDescriptor = { id: 'lidl', name: 'Lidl Plus', shortName: 'Lidl', kind: 'store', auth: 'webview_oauth', chain: { pattern: /\blidl\b/i, label: 'Lidl' }, merchantAliases: ['lidl', 'lidl plus'], repairReceipts: true };

export function createLidlSource(deps: LidlDeps = defaults()): ReceiptSource {
  const cfg = async () => lidlConfig({ appVersion: await deps.appVersion() });
  const keeper = createTokenKeeper({ sourceId: 'lidl', persistAccess: true, secrets: deps.secrets, db: deps.db, refresh: async (rt) => refreshTokens(await cfg(), rt, deps.fetch) });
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
      const { code, error } = parseRedirect(redirect, c.redirectUri) ?? {};
      if (error || !code) throw new Error(`lidl login: ${error ?? 'no code'}`);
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

export const lidlSource = createLidlSource();
export const source = lidlSource;
