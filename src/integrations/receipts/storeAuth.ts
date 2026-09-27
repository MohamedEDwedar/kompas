import type { Db } from '@/data/db';
import { getSourceRow, upsertSourceRow } from '@/data/repos/receiptSources';
import { NotLoggedIn, type SourceHealth } from './source';

// Phase 7 (phone spec §9.2, §16.6): the refresh token lives in SecureStore, the access token in memory. A 401
// refreshes once and retries once; a second 401 (or a refused refresh) means the owner logs in again.
export interface Tokens { accessToken: string; refreshToken: string; expiresIn: number }
export interface SecretStore { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; del(key: string): Promise<void> }

/** A 401 from a store API. */
export class StoreAuthError extends Error { constructor(public sourceId: string) { super(`${sourceId}: 401`); } }
/** Any other refusal: counted as a failure, never retried in a loop. */
export class StoreHttpError extends Error { constructor(public sourceId: string, public status: number) { super(`${sourceId}: HTTP ${status}`); } }

export function createTokenKeeper(o: { sourceId: string; secrets: SecretStore; db: () => Db; refresh: (refreshToken: string) => Promise<Tokens>; secretKey?: string }) {
  const key = o.secretKey ?? `${o.sourceId}.refreshToken`;
  let cache: { access: string; expiresAt: number } | null = null;
  const loggedOut = async () => {
    cache = null;
    await upsertSourceRow(o.db(), { sourceId: o.sourceId, status: 'not_logged_in' });
    return new NotLoggedIn(o.sourceId);
  };
  async function access(force: boolean): Promise<string> {
    if (!force && cache && cache.expiresAt - 60_000 > Date.now()) return cache.access;
    const rt = await o.secrets.get(key);
    if (!rt) throw await loggedOut();
    let t: Tokens;
    try {
      t = await o.refresh(rt);
    } catch (e) {
      if (e instanceof StoreAuthError || (e instanceof StoreHttpError && e.status === 400)) throw await loggedOut();
      throw e;
    }
    if (t.refreshToken && t.refreshToken !== rt) await o.secrets.set(key, t.refreshToken);
    cache = { access: t.accessToken, expiresAt: Date.now() + t.expiresIn * 1000 };
    return cache.access;
  }
  return {
    async save(t: Tokens) {
      await o.secrets.set(key, t.refreshToken);
      cache = { access: t.accessToken, expiresAt: Date.now() + t.expiresIn * 1000 };
      await upsertSourceRow(o.db(), { sourceId: o.sourceId, status: 'ok', lastError: null, consecutiveFailures: 0 });
    },
    async forget() {
      cache = null;
      await o.secrets.del(key);
      await upsertSourceRow(o.db(), { sourceId: o.sourceId, status: 'not_logged_in', lastError: null, consecutiveFailures: 0 });
    },
    async withAccess<T>(fn: (accessToken: string) => Promise<T>): Promise<T> {
      try {
        return await fn(await access(false));
      } catch (e) {
        if (!(e instanceof StoreAuthError)) throw e;
      }
      try {
        return await fn(await access(true));
      } catch (e) {
        if (e instanceof StoreAuthError) throw await loggedOut();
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
