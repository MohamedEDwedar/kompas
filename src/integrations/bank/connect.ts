import { eq } from 'drizzle-orm';
import { randomBytes } from '@noble/hashes/utils.js';
import type { Db } from '@/data/db';
import { bankConnections } from '@/data/schema';
import { deleteConnection, insertConnection, upsertAccountsForConnection, type AccountKind } from '@/data/repos/bankConnections';
import { getSetting, setSetting } from '@/data/repos/settings';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import { getLargeSecret, putLargeSecret } from '@/integrations/secrets/largeSecret';
import { log } from '@/lib/log';
import { makeEbClient, type EbAspsp, type EbClient } from './enableBanking';
import { EB_APP_ID, EB_KEY } from './credentials';
import { b64url, mintJwt } from './jwt';

// Connecting a bank (phone spec §8.2): the consent opens in the browser, the bank sends the owner back to
// kompas://bank/callback?code=…&state=…, and the code becomes an aggregator session with its accounts.
// Enable Banking accepts only https redirects: REDIRECT_URL is a static page (repo MohamedRDwedar/kompas-bank) that
// forwards its query unchanged to kompas://bank/callback. The code is useless without the app's signed requests.
export const REDIRECT_URL = 'https://mohamedrdwedar.github.io/kompas-bank/callback/';
const CONSENT_DAYS = 180;
const PENDING = 'eb.pendingConnect';
interface Pending { state: string; aspsp: { name: string; country: string }; startedAt: string; connectionId: number | null }
// Every consent still open, by its state: starting a second bank before the first one's callback arrives
// keeps both completable. One older than a day is dropped when the next one starts.
type PendingByState = Record<string, Pending>;
const PENDING_TTL_MS = 86_400_000;
async function readPending(db: Db): Promise<PendingByState> {
  return (await getSetting<PendingByState>(db, PENDING)) ?? {};
}
async function writePending(db: Db, all: PendingByState): Promise<void> {
  await setSetting(db, PENDING, Object.keys(all).length ? all : null);
}

/** Checks the application with GET /application first; only a working id + key pair is stored.
 *  An empty key keeps the stored one (editing the id): it is checked with the id, and only the id is replaced. */
export async function saveApplication(i: { applicationId: string; privateKeyPem: string }, deps: { fetch: typeof fetch; now: () => Date }): Promise<void> {
  const applicationId = i.applicationId.trim();
  const given = i.privateKeyPem.trim();
  const pem = given || (await getLargeSecret(EB_KEY).catch(() => null)) || '';
  mintJwt(applicationId, pem, deps.now()); // throws 'bad-key' for a key that is not RSA PEM
  await makeEbClient({ fetch: deps.fetch, token: async () => mintJwt(applicationId, pem, deps.now()) }).application();
  // The key first, the id last: the id marks a complete application, so a failed key write leaves the setup form showing.
  if (given) await putLargeSecret(EB_KEY, pem);
  await setSecret(EB_APP_ID, applicationId);
}

/** Set up only when both halves are stored (a phone that lost the key to a failed save shows the setup form again). */
export async function applicationInfo(): Promise<{ configured: boolean; appId: string; appIdShort: string }> {
  const [id, key] = await Promise.all([getSecret(EB_APP_ID).catch(() => null), getLargeSecret(EB_KEY).catch(() => null)]);
  const configured = !!id && !!key;
  return { configured, appId: configured ? id : '', appIdShort: configured ? id.slice(0, 8) : '' };
}

export async function hasApplication(): Promise<boolean> {
  return (await applicationInfo()).configured;
}

/** The consent URL for one bank; `connectionId` renews that connection's consent instead of adding one. */
export async function startConnect(db: Db, client: EbClient, aspsp: { name: string; country: string }, now: Date, connectionId: number | null = null): Promise<{ authorizationUrl: string; state: string }> {
  const state = b64url(randomBytes(16));
  const validUntil = new Date(now.getTime() + CONSENT_DAYS * 86_400_000).toISOString();
  const r = await client.auth({ aspsp, redirectUrl: REDIRECT_URL, validUntil, state });
  const open = Object.fromEntries(Object.entries(await readPending(db)).filter(([, p]) => now.getTime() - Date.parse(p.startedAt) < PENDING_TTL_MS));
  await writePending(db, { ...open, [state]: { state, aspsp, startedAt: now.toISOString(), connectionId } });
  return { authorizationUrl: r.url, state };
}

export function parseCallback(url: string): { code: string | null; state: string | null; error: string | null } {
  const query = url.split('?')[1]?.split('#')[0] ?? '';
  const p = new Map(query.split('&').filter(Boolean).map((kv) => {
    const [k, v = ''] = kv.split('=');
    return [decodeURIComponent(k), decodeURIComponent(v.replace(/\+/g, ' '))] as const;
  }));
  return { code: p.get('code') ?? null, state: p.get('state') ?? null, error: p.get('error') ?? null };
}

// cash_account_type (ISO 20022 ExternalCashAccountType1Code) → the account's kind.
export function kindOf(cashAccountType: string | null): AccountKind {
  if (!cashAccountType || cashAccountType === 'CACC') return 'current';
  if (cashAccountType === 'SVGS') return 'savings';
  if (cashAccountType === 'CARD') return 'card';
  return 'other';
}

/** The bank's redirect: checks the state, turns the code into a session, stores the connection and accounts. */
export async function completeConnect(db: Db, client: EbClient, callbackUrl: string, now: Date): Promise<{ connectionId: number; accounts: number; aspspName: string }> {
  const { code, state, error } = parseCallback(callbackUrl);
  const all = await readPending(db);
  const pending = state && Object.hasOwn(all, state) ? all[state] : undefined; // never a prototype key such as `constructor`
  if (!pending?.aspsp || !state) throw new Error('state mismatch');
  const { [state]: _done, ...rest } = all;
  if (!code) {
    await writePending(db, rest);
    throw new Error(`consent refused: ${error ?? 'no code'}`);
  }
  const s = await client.session(code);
  let connectionId = pending.connectionId;
  const sessionIdRef = `eb.session.${state}`;
  if (connectionId != null) {
    const [old] = await db.select({ ref: bankConnections.sessionIdRef }).from(bankConnections).where(eq(bankConnections.id, connectionId));
    if (old) await deleteSecret(old.ref).catch(() => {});
    await db.update(bankConnections).set({ sessionIdRef, validUntil: s.access.valid_until, status: 'active', lastError: null }).where(eq(bankConnections.id, connectionId));
  } else {
    connectionId = await insertConnection(db, { aspspName: pending.aspsp.name, aspspCountry: pending.aspsp.country, validUntil: s.access.valid_until, sessionIdRef });
  }
  await setSecret(sessionIdRef, s.session_id);
  await upsertAccountsForConnection(db, connectionId, s.accounts.map((a) => ({ externalId: a.uid, iban: a.iban ?? '', name: a.name ?? a.product ?? pending.aspsp.name, accountKind: kindOf(a.cash_account_type) })));
  await writePending(db, rest);
  log.info('bank connected', { aspsp: pending.aspsp.name, accounts: s.accounts.length });
  return { connectionId, accounts: s.accounts.length, aspspName: pending.aspsp.name };
}

/** Ends the session at the aggregator (best effort), forgets it here; accounts and transactions stay. */
export async function disconnect(db: Db, client: EbClient | null, connectionId: number): Promise<void> {
  const [row] = await db.select({ ref: bankConnections.sessionIdRef }).from(bankConnections).where(eq(bankConnections.id, connectionId));
  if (row) {
    const sessionId = await getSecret(row.ref).catch(() => null);
    if (client && sessionId) await client.deleteSession(sessionId).catch((e) => log.warn('eb deleteSession failed', String(e)));
    await deleteSecret(row.ref).catch(() => {});
  }
  await deleteConnection(db, connectionId);
}

/** The bank picker's list, fetched at most once a day: ABN AMRO first (the owner's bank), then A–Z. */
export async function cachedAspsps(db: Db, client: EbClient, now: Date): Promise<EbAspsp[]> {
  const cached = await getSetting<{ fetchedAt: string; list: EbAspsp[] }>(db, 'eb.aspsps');
  if (cached && now.getTime() - Date.parse(cached.fetchedAt) < 86_400_000) return cached.list;
  const list = (await client.aspsps('NL', 'personal')).sort((a, b) => Number(!/^abn\s*amro/i.test(a.name)) - Number(!/^abn\s*amro/i.test(b.name)) || a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }));
  await setSetting(db, 'eb.aspsps', { fetchedAt: now.toISOString(), list });
  return list;
}
