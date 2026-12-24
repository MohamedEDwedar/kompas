import { eq } from 'drizzle-orm';
import { randomBytes } from '@noble/hashes/utils.js';
import type { Db } from '@/data/db';
import { bankConnections } from '@/data/schema';
import { dropOpenConsentAlerts } from '@/data/repos/alerts';
import { connectionsWithAccounts, deleteConnection, insertConnection, upsertAccountsForConnection } from '@/data/repos/bankConnections';
import { getSetting, setSetting } from '@/data/repos/settings';
import { secretStore } from '@/integrations/secrets/registry';
import { readSecretOrNull } from '@/integrations/secrets/readOrNull';
import { secretKey } from '@/integrations/secrets/keys';
import { log } from '@/lib/log';
import { credentialInfo, saveCredentials } from './credentials';
import { bankSettingKey } from './keys';
import { isPinnedAspsp } from '@/integrations/banks/registry';
import { bankConfig, defaultAggregator } from './registry';
import type { Bank, BankAggregator, Credentials } from './types';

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

/** The setup form's save (the aggregator's credentialSpec fields by id): see credentials.ts saveCredentials. */
export async function saveApplication(i: Credentials, deps: { fetch: typeof fetch; now: () => Date }): Promise<void> {
  await saveCredentials(defaultAggregator(deps), i);
}

export const applicationInfo = () => credentialInfo(defaultAggregator({}));

// Test seam (no production caller): the tests assert the saved application through it.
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
export async function completeConnect(db: Db, agg: BankAggregator, callbackUrl: string): Promise<{ connectionId: number; accounts: number; aspspName: string }> {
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
  const sessionIdRef = secretKey.bankSession(agg.storagePrefix, state);
  if (connectionId != null) {
    const [old] = await db.select({ ref: bankConnections.sessionIdRef }).from(bankConnections).where(eq(bankConnections.id, connectionId));
    if (old) await secretStore().delete(old.ref).catch(() => {});
    await db.update(bankConnections).set({ sessionIdRef, validUntil: s.validUntil, status: 'active', lastError: null }).where(eq(bankConnections.id, connectionId));
  } else {
    connectionId = await insertConnection(db, { aggregator: agg.id, aspspName: pending.aspsp.name, aspspCountry: pending.aspsp.country, validUntil: s.validUntil, sessionIdRef });
  }
  await secretStore().set(sessionIdRef, s.sessionId);
  const holding = await connectionsWithAccounts(db);
  await upsertAccountsForConnection(db, connectionId, s.accounts.map((a) => ({ externalId: a.ref, iban: a.iban ?? '', name: a.name ?? pending.aspsp.name, accountKind: a.kind })), agg.id);
  const emptied = await dropEmptied(db, holding).catch((e) => { log.warn('bank: old connection not removed', String(e)); return [] as number[]; });
  await writePending(db, agg, Object.fromEntries(Object.entries(rest).filter(([, p]) => p.connectionId == null || !emptied.includes(p.connectionId))));
  log.info('bank connected', { aspsp: pending.aspsp.name, accounts: s.accounts.length });
  return { connectionId, accounts: s.accounts.length, aspspName: pending.aspsp.name };
}

/**
 * The same bank added again (after a restore, Reconnect opens Add bank) takes the accounts over: a connection that held accounts
 * before (`holding`) and holds none now is a leftover, whose last sync would stay the oldest for good. One that never had an account
 * was not in `holding` and stays. The old session is only forgotten, as when a consent is renewed: the new one may be the same at the bank.
 */
async function dropEmptied(db: Db, holding: number[]): Promise<number[]> {
  const still = await connectionsWithAccounts(db);
  const emptied = holding.filter((id) => !still.includes(id));
  for (const id of emptied) {
    await disconnect(db, null, id);
    await dropOpenConsentAlerts(db, id);
  }
  return emptied;
}

/** Ends the session at the aggregator (best effort), forgets it here; accounts and transactions stay. */
export async function disconnect(db: Db, agg: BankAggregator | null, connectionId: number): Promise<void> {
  const [row] = await db.select({ ref: bankConnections.sessionIdRef }).from(bankConnections).where(eq(bankConnections.id, connectionId));
  if (row) {
    const sessionId = await readSecretOrNull('bank session', () => secretStore().get(row.ref));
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
