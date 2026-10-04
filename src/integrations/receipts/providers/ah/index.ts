import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import { buildAuthUrl, parseRedirect } from '@/integrations/oauth/redirect';
import { descriptor } from './descriptor';
import type { ReceiptSource, ReceiptSummary } from '../../source';
import { createTokenKeeper, loginCode } from '../../storeAuth';
import type { SecretStore } from '@/integrations/secrets/types';
import { AH_CLIENT_ID, AH_LOGIN_URL, AH_REDIRECT, exchangeCode, getPosReceipt, listPosReceipts, refreshTokens } from './client';
import { normaliseAh } from './normalise';

// Phase 7 (phone spec §9.3): Albert Heijn (Bonuskaart receipts) as a receipt source. The AH login sends no
// PKCE (python-appie's authorize URL has none); the Bonuskaart must be linked to the account and scanned.
export interface AhDeps { fetch: typeof fetch; secrets: SecretStore; db: () => Db }
const defaults = (): AhDeps => ({ fetch: (...a) => fetch(...a), secrets: { get: getSecret, set: setSecret, delete: deleteSecret }, db: getDb });


export type AhKeeper = ReturnType<typeof createTokenKeeper>;
export const createAhKeeper = (d: AhDeps): AhKeeper => createTokenKeeper({ sourceId: 'ah', persistAccess: true, secrets: d.secrets, db: d.db, refresh: (rt) => refreshTokens(rt, d.fetch) });
// AH rotates the refresh token on every refresh: ONE keeper per process, shared with the price adapter, or the other keeper's cached token dies.
let shared: AhKeeper | null = null;
export const sharedAhKeeper = (): AhKeeper => (shared ??= createAhKeeper(defaults()));

// No deps: the process-wide keeper. Injected deps (tests) get their own keeper unless one is passed.
export function createAhSource(injected?: AhDeps, keeperOverride?: AhKeeper): ReceiptSource {
  const deps = injected ?? defaults();
  const keeper = keeperOverride ?? (injected ? createAhKeeper(deps) : sharedAhKeeper());
  // The detail has no date or total: they come from the list the sync just read.
  const seen = new Map<string, ReceiptSummary>();
  const list = async (since: Date) => {
    const rows = await keeper.withAccess((tok) => listPosReceipts(tok, since, deps.fetch));
    const out = rows.map((r) => ({ externalId: String(r.id), purchasedAt: r.dateTime.slice(0, 10), totalCents: Math.round(r.totalAmount.amount * 100) }));
    for (const s of out) seen.set(s.externalId, s);
    return out;
  };
  return {
    id: descriptor.id, displayName: descriptor.name, auth: descriptor.auth, merchantAliases: descriptor.merchantAliases,
    async login(ctx) {
      const startUrl = buildAuthUrl(AH_LOGIN_URL, { client_id: AH_CLIENT_ID, redirect_uri: AH_REDIRECT, response_type: 'code' });
      const redirect = await ctx.openWebView({ startUrl, redirectPrefix: AH_REDIRECT, title: 'Albert Heijn' });
      const code = loginCode('ah', parseRedirect(redirect, AH_REDIRECT));
      await keeper.save(await exchangeCode(code, deps.fetch));
    },
    logout: () => keeper.forget(),
    health: (db) => keeper.health(db),
    listReceipts: list,
    async getReceipt(id) {
      if (!seen.has(id)) await list(new Date(Date.now() - 90 * 86_400_000));
      const s = seen.get(id);
      const detail = await keeper.withAccess((tok) => getPosReceipt(tok, id, deps.fetch));
      return { ...normaliseAh(detail, { externalId: id, purchasedAt: s?.purchasedAt ?? new Date().toISOString().slice(0, 10), totalCents: s?.totalCents ?? null }), raw: JSON.stringify(detail) };
    },
  };
}

export const source = createAhSource();
