import { eq } from 'drizzle-orm';
import { randomBytes } from '@noble/hashes/utils.js';
import type { Db } from '@/data/db';
import { bankConnections } from '@/data/schema';
import { deleteConnection, insertConnection, upsertAccountsForConnection } from '@/data/repos/bankConnections';
import { getSetting, setSetting } from '@/data/repos/settings';
import { largeSecretStore, secretStore } from '@/integrations/secrets/registry';
import { secretKey } from '@/integrations/secrets/keys';
import { log } from '@/lib/log';
import { EB_APP_ID, EB_KEY, storedParts } from './credentials';
import { bankSettingKey } from './keys';
import { isPinnedAspsp } from '@/integrations/banks/registry';
import { bankConfig, defaultAggregator } from './registry';
import type { Bank, BankAggregator } from './types';

export { kindOf } from './providers/enablebanking/map';

// Connecting a bank (phone spec §8.2): the consent opens in the browser, the bank sends the owner back to
// kompas://bank/callback?code=…&state=…, and the code becomes an aggregator session with its accounts.
// Enable Banking accepts only https redirects: the redirect URL (config/bank.json) is a static page (repo
// MohamedRDwedar/kompas-bank) that forwards its query unchanged to kompas://bank/callback. The code is useless
// without the app's signed requests.
export const REDIRECT_URL = bankConfig.redirectUrl;
const PENDING = 'pendingConnect';
const newState = () => btoa(String.fromCharCode(...randomBytes(16))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
interface Pending { state: string; aspsp: { name: string; country: string }; startedAt: string; connectionId: number | null }
// Every consent still open, by its state: starting a second bank before the first one's callback arrives
// keeps both completable. One older than a day is dropped when the next one starts.
type PendingByState = Record<string, Pending>;
const PENDING_TTL_MS = 86_400_000;
async function readPending(db: Db, agg: BankAggregator): Promise<PendingByState> {
  return (await getSetting<PendingByState>(db, bankSettingKey(agg, PENDING))) ?? {};
}
async function writePending(db: Db, agg: BankAggregator, all: PendingByState): Promise<void> {
  await setSetting(db, bankSettingKey(agg, PENDING), Object.keys(all).length ? all : null);
}

/** Checks the credentials with the aggregator first; only a working id + key pair is stored.
 *  An empty key keeps the stored one (editing the id): it is checked with the id, and only the id is replaced. */
export async function saveApplication(i: { applicationId: string; privateKeyPem: string }, deps: { fetch: typeof fetch; now: () => Date }): Promise<void> {
  const applicationId = i.applicationId.trim();
  const given = i.privateKeyPem.trim();
  const agg = defaultAggregator(deps);
  const pem = given || (await storedParts()).key || '';
  await agg.verifyCredentials({ applicationId, privateKeyPem: pem }); // throws 'bad-key' for a key that is not RSA PEM
  // The key first, the id last: the id marks a complete application, so a failed key write leaves the setup form showing.
  if (given) await largeSecretStore().put(EB_KEY, pem);
  await secretStore().set(EB_APP_ID, applicationId);
}

/** Set up only when both halves are stored (a phone that lost the key to a failed save shows the setup form again). */
export async function applicationInfo(): Promise<{ configured: boolean; appId: string; appIdShort: string }> {
  const { id, key } = await storedParts();
  const configured = !!id && !!key;
  return { configured, appId: configured ? id : '', appIdShort: configured ? id.slice(0, 8) : '' };
}

export async function hasApplication(): Promise<boolean> {
  return (await applicationInfo()).configured;
}

/** The consent URL for one bank; `connectionId` renews that connection's consent instead of adding one. */
export async function startConnect(db: Db, agg: BankAggregator, bank: { name: string; country: string }, now: Date, connectionId: number | null = null): Promise<{ authorizationUrl: string; state: string }> {
  const state = newState();
  const validUntil = new Date(now.getTime() + bankConfig.consentDays * 86_400_000).toISOString();
  const r = await agg.startConsent({ bank, redirectUrl: REDIRECT_URL, validUntil, state });
  const open = Object.fromEntries(Object.entries(await readPending(db, agg)).filter(([, p]) => now.getTime() - Date.parse(p.startedAt) < PENDING_TTL_MS));
  await writePending(db, agg, { ...open, [state]: { state, aspsp: bank, startedAt: now.toISOString(), connectionId } });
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

/** The bank's redirect: checks the state, turns the code into a session, stores the connection and accounts. */
export async function completeConnect(db: Db, agg: BankAggregator, callbackUrl: string, now: Date): Promise<{ connectionId: number; accounts: number; aspspName: string }> {
  const { code, state, error } = parseCallback(callbackUrl);
  const all = await readPending(db, agg);
  const pending = state && Object.hasOwn(all, state) ? all[state] : undefined; // never a prototype key such as `constructor`
  if (!pending?.aspsp || !state) throw new Error('state mismatch');
  const { [state]: _done, ...rest } = all;
  if (!code) {
    await writePending(db, agg, rest);
    throw new Error(`consent refused: ${error ?? 'no code'}`);
  }
  const s = await agg.completeConsent(code);
  let connectionId = pending.connectionId;
  const sessionIdRef = secretKey.bankSession(state);
  if (connectionId != null) {
    const [old] = await db.select({ ref: bankConnections.sessionIdRef }).from(bankConnections).where(eq(bankConnections.id, connectionId));
    if (old) await secretStore().delete(old.ref).catch(() => {});
    await db.update(bankConnections).set({ sessionIdRef, validUntil: s.validUntil, status: 'active', lastError: null }).where(eq(bankConnections.id, connectionId));
  } else {
    connectionId = await insertConnection(db, { aggregator: agg.id, aspspName: pending.aspsp.name, aspspCountry: pending.aspsp.country, validUntil: s.validUntil, sessionIdRef });
  }
  await secretStore().set(sessionIdRef, s.sessionId);
  await upsertAccountsForConnection(db, connectionId, s.accounts.map((a) => ({ externalId: a.ref, iban: a.iban ?? '', name: a.name ?? pending.aspsp.name, accountKind: a.kind })), agg.id);
  await writePending(db, agg, rest);
  log.info('bank connected', { aspsp: pending.aspsp.name, accounts: s.accounts.length });
  return { connectionId, accounts: s.accounts.length, aspspName: pending.aspsp.name };
}

/** Ends the session at the aggregator (best effort), forgets it here; accounts and transactions stay. */
export async function disconnect(db: Db, agg: BankAggregator | null, connectionId: number): Promise<void> {
  const [row] = await db.select({ ref: bankConnections.sessionIdRef }).from(bankConnections).where(eq(bankConnections.id, connectionId));
  if (row) {
    const sessionId = await secretStore().get(row.ref).catch(() => null);
    if (agg && sessionId) await agg.revoke(sessionId).catch((e) => log.warn('bank revoke failed', String(e)));
    await secretStore().delete(row.ref).catch(() => {});
  }
  await deleteConnection(db, connectionId);
}

/** The bank picker's list, fetched at most once a day: ABN AMRO first (the owner's bank), then A–Z. */
export async function listBanksCached(db: Db, agg: BankAggregator, now: Date): Promise<Bank[]> {
  const key = bankSettingKey(agg, 'aspsps');
  const cached = await getSetting<{ fetchedAt: string; list: Bank[] }>(db, key);
  if (cached && now.getTime() - Date.parse(cached.fetchedAt) < 86_400_000) return cached.list;
  const list = (await agg.listBanks('NL')).sort((a, b) => Number(!isPinnedAspsp(a.name)) - Number(!isPinnedAspsp(b.name)) || a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }));
  await setSetting(db, key, { fetchedAt: now.toISOString(), list });
  return list;
}
