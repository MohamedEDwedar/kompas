import { createMemoryOAuth } from '../providers/memory';
import { OAuthRefreshRejected } from '../types';

const app = { clientId: 'c', authorizationEndpoint: 'https://x/auth', tokenEndpoint: 'https://x/token', scopes: ['s'], redirect: { scheme: 'kompas', path: 'auth/mail-callback' } };

test('authorize returns tokens; cancel returns null; a rejected refresh is a typed error', async () => {
  const p = createMemoryOAuth({ authorize: [{ accessToken: 'a', refreshToken: 'r', expiresAt: 2e12, idToken: null }, null], refresh: [new OAuthRefreshRejected('invalid_grant')] });
  expect((await p.authorize(app))!.accessToken).toBe('a');
  expect(await p.authorize(app)).toBeNull();
  await expect(p.refresh(app, 'r')).rejects.toBeInstanceOf(OAuthRefreshRejected);
});

test('the auth-session adapter maps a refresh failure and builds the golden request', async () => {
  await jest.isolateModulesAsync(async () => {
    const calls: unknown[] = [];
    jest.doMock('expo-auth-session', () => ({
      ResponseType: { Code: 'code' }, makeRedirectUri: (o: { native?: string }) => o.native ?? 'kompas://auth/mail-callback',
      AuthRequest: class { codeVerifier = 'v'; constructor(public o: unknown) { calls.push(o); } promptAsync = async () => ({ type: 'success', params: { code: 'c' } }); },
      exchangeCodeAsync: async () => ({ accessToken: 'a', refreshToken: 'r', expiresIn: 3600, idToken: null }),
      refreshAsync: async () => { throw new Error('invalid_grant'); },
    }));
    jest.doMock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));
    const { authSession } = require('../providers/auth-session');
    const gapp = { clientId: 'gid', authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth', tokenEndpoint: 'https://oauth2.googleapis.com/token', scopes: ['https://www.googleapis.com/auth/gmail.readonly'], redirect: { scheme: 'nl.kompas.app', path: 'auth/mail-callback', native: 'nl.kompas.app:/auth/mail-callback' }, extraAuthParams: { access_type: 'offline', prompt: 'consent' } };
    await authSession.authorize(gapp);
    expect(calls[0]).toMatchObject({ clientId: 'gid', redirectUri: 'nl.kompas.app:/auth/mail-callback', responseType: 'code', usePKCE: true, extraParams: { access_type: 'offline', prompt: 'consent' } });
    await expect(authSession.refresh(gapp, 'r')).rejects.toMatchObject({ name: 'OAuthRefreshRejected' });
  });
});

test('the webview-pkce adapter: PKCE S256 login in the host web view, form-encoded code exchange, typed errors', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock('expo-crypto', () => ({
      getRandomBytes: (n: number) => new Uint8Array(n).fill(7), CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { BASE64: 'base64' },
      digestStringAsync: async () => 'CHAL+/=',
    }));
    const { createWebviewPkce } = require('../providers/webview-pkce');
    const opened: { startUrl: string; redirectPrefix: string }[] = [];
    const bodies: string[] = [];
    let status = 200;
    const f = (async (_u: string, init: { body: string }) => { bodies.push(init.body); return { ok: status < 400, status, json: async () => ({ access_token: 'a', refresh_token: 'r', expires_in: 60, id_token: 'i' }) }; }) as unknown as typeof fetch;
    const p = createWebviewPkce({ openWebView: async (o: { startUrl: string; redirectPrefix: string }) => { opened.push(o); return 'kompas://cb?code=CODE'; }, fetch: f });
    const wapp = { clientId: 'c', authorizationEndpoint: 'https://x/auth', tokenEndpoint: 'https://x/token', scopes: ['a', 'b'], redirect: { scheme: 'kompas', path: 'cb' } };
    const t = await p.authorize(wapp);
    expect(t).toMatchObject({ accessToken: 'a', refreshToken: 'r', idToken: 'i' });
    expect(opened[0].startUrl).toContain('code_challenge=CHAL-_');
    expect(opened[0].startUrl).toContain('code_challenge_method=S256');
    expect(opened[0].redirectPrefix).toBe('kompas://cb');
    expect(bodies[0]).toMatch(/^grant_type=authorization_code&code=CODE&redirect_uri=kompas%3A%2F%2Fcb&code_verifier=[\w-]+&client_id=c$/);
    status = 400;
    await expect(p.refresh(wapp, 'r')).rejects.toMatchObject({ name: 'OAuthRefreshRejected' });
    status = 503;
    await expect(p.refresh(wapp, 'r')).rejects.toMatchObject({ name: 'OAuthNetworkError' });
  });
});

jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));
test('connectMailbox stores the mailbox and its token; a cancelled consent stores nothing', async () => {
  const { makeTestDb } = require('@/data/__tests__/testDb');
  const { listMailAccounts } = require('@/data/repos/mail');
  const { connectMailbox } = require('@/integrations/mail/oauth');
  const { db } = makeTestDb();
  const secrets = new Map<string, string>();
  const deps = (flow: ReturnType<typeof createMemoryOAuth>) => ({ provider: 'gmail_api', app, flow, profile: async () => ({ address: 'mo@gmail.com' }), db, setSecret: async (k: string, v: string) => { secrets.set(k, v); } });
  expect(await connectMailbox(deps(createMemoryOAuth({ authorize: [null] })))).toBeNull();
  expect(secrets.size).toBe(0);
  const r = await connectMailbox(deps(createMemoryOAuth({ authorize: [{ accessToken: 'a', refreshToken: null, expiresAt: 5, idToken: null }] })));
  expect(secrets.get(`mail.token.${r.accountId}`)).toBe(JSON.stringify({ accessToken: 'a', refreshToken: '', expiresAt: 5 }));
  expect((await listMailAccounts(db))[0]).toMatchObject({ address: 'mo@gmail.com', secretRef: `mail.token.${r.accountId}` });
});
