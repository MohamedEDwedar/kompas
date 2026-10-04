import { makeTestDb } from '@/data/__tests__/testDb';
import { getSourceRow } from '@/data/repos/receiptSources';
import { asLoginError, createTokenKeeper, loginCode, loginFailureOf, StoreAuthError, StoreHttpError, StoreLoginError, type Tokens } from '../storeAuth';

// An access token outlives an app restart: a new keeper over the same SecretStore reuses it instead of refreshing.
const memSecrets = () => { const m = new Map<string, string>(); return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); }, m }; };
const tok = (n: number, expiresIn = 3600): Tokens => ({ accessToken: `a${n}`, refreshToken: `r${n}`, expiresIn });
function setup() {
  const { db } = makeTestDb();
  const secrets = memSecrets();
  const refresh = jest.fn(async (_rt: string): Promise<Tokens> => tok(2));
  const keeper = (persistAccess = true) => createTokenKeeper({ sourceId: 'x', secrets, db: () => db, refresh, persistAccess });
  return { db, secrets, refresh, keeper };
}

test('a restarted keeper reuses the persisted, still-valid access token without refreshing', async () => {
  const s = setup();
  await s.keeper().save(tok(1));
  const seen: string[] = [];
  await s.keeper().withAccess(async (a) => { seen.push(a); });
  expect(seen).toEqual(['a1']);
  expect(s.refresh).not.toHaveBeenCalled();
});

test('an expired persisted token is refreshed once and the new access token is persisted', async () => {
  const s = setup();
  await s.secrets.set('x.refreshToken', 'r1');
  await s.secrets.set('x.accessToken', JSON.stringify({ access: 'old', expiresAt: Date.now() - 1000 }));
  const seen: string[] = [];
  await s.keeper().withAccess(async (a) => { seen.push(a); });
  expect(seen).toEqual(['a2']);
  expect(s.refresh).toHaveBeenCalledTimes(1);
  expect(s.refresh).toHaveBeenCalledWith('r1');
  expect(JSON.parse(s.secrets.m.get('x.accessToken')!).access).toBe('a2');
  expect(s.secrets.m.get('x.refreshToken')).toBe('r2');
});

test('forget removes the persisted access token', async () => {
  const s = setup();
  const k = s.keeper();
  await k.save(tok(1));
  expect(s.secrets.m.has('x.accessToken')).toBe(true);
  await k.forget();
  expect(s.secrets.m.has('x.accessToken')).toBe(false);
  expect(s.secrets.m.has('x.refreshToken')).toBe(false);
});

test('a refresh failing with HTTP 504 keeps the refresh token, does not log out and is not retried', async () => {
  const s = setup();
  await s.secrets.set('x.refreshToken', 'r1');
  s.refresh.mockRejectedValue(new StoreHttpError('x', 504));
  await expect(s.keeper().withAccess(async () => 1)).rejects.toBeInstanceOf(StoreHttpError);
  expect(s.refresh).toHaveBeenCalledTimes(1);
  expect(s.secrets.m.get('x.refreshToken')).toBe('r1');
  expect((await getSourceRow(s.db, 'x'))?.status).not.toBe('not_logged_in');
});

test('a keeper without persistAccess writes no accessToken key', async () => {
  const s = setup();
  await s.keeper(false).save(tok(1));
  await s.keeper(false).withAccess(async () => 1);
  expect([...s.secrets.m.keys()]).toEqual(['x.refreshToken']);
});

test('a SecureStore failure persisting the access token does not fail save() or access()', async () => {
  const s = setup();
  const failing = { ...s.secrets, set: async (k: string, v: string) => { if (k === 'x.accessToken') throw new Error('keystore full'); await s.secrets.set(k, v); } };
  const k = createTokenKeeper({ sourceId: 'x', secrets: failing, db: () => s.db, refresh: s.refresh, persistAccess: true });
  await k.save(tok(1));
  expect(await k.withAccess(async (a) => a)).toBe('a1'); // from the in-memory cache
  expect(s.secrets.m.has('x.refreshToken')).toBe(true);
  const fresh = createTokenKeeper({ sourceId: 'x', secrets: failing, db: () => s.db, refresh: s.refresh, persistAccess: true });
  expect(await fresh.withAccess(async (a) => a)).toBe('a2'); // refreshed: its persist fails quietly too
});

// A token exchange's failures as the owner sees them (asLoginError), and a login redirect's error (loginCode).
test.each([
  [new StoreAuthError('x'), 'credentials'],
  [new StoreHttpError('x', 400), 'credentials'],
  [new StoreHttpError('x', 500), 'changed'],
  [new TypeError('Network request failed'), 'network'],
])('asLoginError maps %s to %s', async (err, failure) => {
  const e = await asLoginError('x', async () => { throw err; }).catch((x) => x);
  expect(e).toBeInstanceOf(StoreLoginError);
  expect(loginFailureOf(e)).toBe(failure);
});

test('asLoginError passes a result, a StoreLoginError and an unknown error through', async () => {
  expect(await asLoginError('x', async () => 7)).toBe(7);
  const own = new StoreLoginError('x', 'changed', 'd');
  await expect(asLoginError('x', async () => { throw own; })).rejects.toBe(own);
  const other = new Error('keystore');
  await expect(asLoginError('x', async () => { throw other; })).rejects.toBe(other);
  expect(loginFailureOf(other)).toBe('unknown');
});

test('loginCode: the code; access_denied is the owner refusing; another OAuth error is try-again; no code means the flow changed', () => {
  expect(loginCode('x', { code: 'C' })).toBe('C');
  const fail = (r: { code?: string; error?: string } | null) => { try { loginCode('x', r); } catch (e) { return loginFailureOf(e); } };
  expect(fail({ error: 'access_denied' })).toBe('credentials');
  expect(fail({ error: 'server_error' })).toBe('unknown');
  expect(fail({})).toBe('changed');
  expect(fail(null)).toBe('changed');
});

test('concurrent calls share one refresh: both get the token, nobody is logged out', async () => {
  const s = setup();
  await s.keeper().save(tok(1, 0)); // expired at once
  const k = s.keeper();
  const [a, b] = await Promise.all([k.withAccess(async (t) => t), k.withAccess(async (t) => t)]);
  expect([a, b]).toEqual(['a2', 'a2']);
  expect(s.refresh).toHaveBeenCalledTimes(1);
  expect((await getSourceRow(s.db, 'x'))?.status).toBe('ok');
});

test('two concurrent 401s refresh once; the later caller reuses the new token', async () => {
  const s = setup();
  const k = s.keeper();
  await k.save(tok(1));
  const seen: string[] = [];
  const call = () => k.withAccess(async (t) => { seen.push(t); if (t === 'a1') throw new StoreAuthError('x'); return t; });
  expect(await Promise.all([call(), call()])).toEqual(['a2', 'a2']);
  expect(s.refresh).toHaveBeenCalledTimes(1);
});

test('soft: a final 401 propagates without logging out; a real 401 still logs out', async () => {
  const s = setup();
  const k = s.keeper();
  await k.save(tok(1));
  await expect(k.withAccess(async () => { throw new StoreAuthError('x'); }, { soft: true })).rejects.toBeInstanceOf(StoreAuthError);
  expect(s.secrets.m.has('x.refreshToken')).toBe(true);
  expect((await getSourceRow(s.db, 'x'))?.status).toBe('ok');
  await expect(k.withAccess(async () => { throw new StoreAuthError('x'); })).rejects.toThrow();
  expect((await getSourceRow(s.db, 'x'))?.status).toBe('not_logged_in');
});
