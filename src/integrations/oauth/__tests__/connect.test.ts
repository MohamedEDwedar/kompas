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
