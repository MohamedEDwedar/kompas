import type { Db } from '@/data/db';
import { getSourceRow, upsertSourceRow } from '@/data/repos/receiptSources';
import { log } from '@/lib/log';
import { NotLoggedIn, type SourceHealth } from './source';

// Phase 7 (phone spec §9.2, §16.6): the refresh token and the access token (with its expiry) live in SecureStore. A 401
// refreshes once and retries once; a second 401 (or a refused refresh) means the owner logs in again.
export interface Tokens { accessToken: string; refreshToken: string; expiresIn: number }
export interface SecretStore { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; del(key: string): Promise<void> }

/** A 401 from a store API. */
export class StoreAuthError extends Error { constructor(public sourceId: string) { super(`${sourceId}: 401`); } }
/** Any other refusal: counted as a failure, never retried in a loop. */
export class StoreHttpError extends Error { constructor(public sourceId: string, public status: number) { super(`${sourceId}: HTTP ${status}`); } }

/** Why a store login failed: the owner's credentials, the store's changed login flow, or the network. */
export type LoginFailure = 'credentials' | 'changed' | 'network' | 'unknown';
export class StoreLoginError extends Error {
  constructor(public sourceId: string, public failure: LoginFailure, public detail: string) { super(`${sourceId} login: ${failure} (${detail})`); }
}
/** Any error a login threw, as its cause (an error that is none of these, such as a SecureStore or WebView fault, is 'unknown': try again). */
export function loginFailureOf(e: unknown): LoginFailure {
  if (e instanceof StoreLoginError) return e.failure;
  if (e instanceof StoreAuthError) return 'credentials';
  if (e instanceof TypeError) return 'network';
  return 'unknown';
}
/** The code out of a login redirect, or the login failure it means: the owner refusing (access_denied) is 'credentials', any other
 *  OAuth error is the store's trouble (try again), and a redirect with no code and no error is a login flow that changed. */
export function loginCode(sourceId: string, r: { code?: string; error?: string } | null): string {
  if (r?.error) throw new StoreLoginError(sourceId, r.error === 'access_denied' ? 'credentials' : 'unknown', r.error.slice(0, 40));
  if (!r?.code) throw new StoreLoginError(sourceId, 'changed', 'no code');
  return r.code;
}
/** A token exchange's failure as a login failure (400/401: the code or credentials were refused). */
export async function asLoginError<T>(sourceId: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof StoreLoginError) throw e;
    if (e instanceof StoreAuthError) throw new StoreLoginError(sourceId, 'credentials', 'HTTP 401');
    if (e instanceof StoreHttpError) throw new StoreLoginError(sourceId, e.status === 400 ? 'credentials' : 'changed', `HTTP ${e.status}`);
    if (e instanceof TypeError) throw new StoreLoginError(sourceId, 'network', String(e).slice(0, 80));
    throw e;
  }
}

export function createTokenKeeper(o: { sourceId: string; secrets: SecretStore; db: () => Db; refresh: (refreshToken: string) => Promise<Tokens>; secretKey?: string; persistAccess?: boolean }) {
  const key = o.secretKey ?? `${o.sourceId}.refreshToken`;
  const accessKey = `${o.sourceId}.accessToken`;
  let cache: { access: string; expiresAt: number } | null = null;
  const valid = (c: typeof cache): c is NonNullable<typeof cache> => !!c && c.expiresAt - 60_000 > Date.now();
  // The access token is persisted too (JSON {access, expiresAt}), so an app restart does not burn a rotating refresh token (opt-in: only for stores with rotating refresh tokens).
  const remember = async (access: string, expiresIn: number) => {
    cache = { access, expiresAt: Date.now() + expiresIn * 1000 };
    // A failed write only costs a refresh after a restart: the in-memory cache is set, and the refresh token is already safe.
    if (o.persistAccess) await o.secrets.set(accessKey, JSON.stringify(cache)).catch((e) => log.warn('receipts.accessToken not persisted', { source: o.sourceId, err: String(e).slice(0, 80) }));
  };
  const persisted = async () => {
    if (!o.persistAccess) return null;
    try { const c = JSON.parse((await o.secrets.get(accessKey)) ?? 'null'); return typeof c?.access === 'string' && typeof c.expiresAt === 'number' ? (c as NonNullable<typeof cache>) : null; } catch { return null; }
  };
  const loggedOut = async () => {
    cache = null;
    if (o.persistAccess) await o.secrets.del(accessKey);
    await upsertSourceRow(o.db(), { sourceId: o.sourceId, status: 'not_logged_in' });
    return new NotLoggedIn(o.sourceId);
  };
  // One refresh at a time: Lidl and AH rotate refresh tokens, so a second refresh with the old token would sign the owner out.
  let inflight: Promise<string> | null = null;
  const refreshNow = (soft: boolean): Promise<string> => inflight ??= (async () => {
    const rt = await o.secrets.get(key);
    if (!rt) throw soft ? new NotLoggedIn(o.sourceId) : await loggedOut();
    let t: Tokens;
    try {
      t = await o.refresh(rt);
    } catch (e) {
      if (!soft && (e instanceof StoreAuthError || (e instanceof StoreHttpError && e.status === 400))) throw await loggedOut();
      throw e;
    }
    if (t.refreshToken && t.refreshToken !== rt) await o.secrets.set(key, t.refreshToken);
    await remember(t.accessToken, t.expiresIn);
    return t.accessToken;
  })().finally(() => { inflight = null; });
  // stale: the token a caller just got a 401 for; if another caller already replaced it, use the new one instead of refreshing again.
  async function access(force: boolean, soft: boolean, stale?: string): Promise<string> {
    if (!force) {
      if (valid(cache)) return cache.access;
      const p = await persisted();
      if (valid(p)) { cache = p; return p.access; }
    } else if (stale && valid(cache) && cache.access !== stale) return cache.access;
    return refreshNow(soft);
  }
  return {
    async save(t: Tokens) {
      await o.secrets.set(key, t.refreshToken);
      await remember(t.accessToken, t.expiresIn);
      await upsertSourceRow(o.db(), { sourceId: o.sourceId, status: 'ok', lastError: null, consecutiveFailures: 0 });
    },
    async forget() {
      cache = null;
      if (o.persistAccess) await o.secrets.del(accessKey);
      await o.secrets.del(key);
      await upsertSourceRow(o.db(), { sourceId: o.sourceId, status: 'not_logged_in', lastError: null, consecutiveFailures: 0 });
    },
    /** soft: for optional calls (coupons): a final 401 or refused refresh never logs the owner out; the error just propagates. */
    async withAccess<T>(fn: (accessToken: string) => Promise<T>, opts: { soft?: boolean } = {}): Promise<T> {
      const soft = !!opts.soft;
      let used: string | undefined;
      try {
        used = await access(false, soft);
        return await fn(used);
      } catch (e) {
        if (!(e instanceof StoreAuthError)) throw e;
      }
      try {
        return await fn(await access(true, soft, used));
      } catch (e) {
        if (e instanceof StoreAuthError && !soft) throw await loggedOut();
        throw e;
      }
    },
    async health(db: Db): Promise<SourceHealth> {
      const row = await getSourceRow(db, o.sourceId);
      const hasToken = !!(await o.secrets.get(key));
      return { loggedIn: hasToken && row?.status !== 'not_logged_in', lastSyncAt: row?.lastSync ?? null, lastError: row?.lastError ?? null, consecutiveFailures: row?.consecutiveFailures ?? 0 };
    },
  };
}
