import { createHash } from 'node:crypto';
import { buildAuthUrl, parseRedirect } from '../redirect';
import { pkce } from '../pkce';
jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(require('node:crypto').randomBytes(n)),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { BASE64: 'base64' },
  digestStringAsync: async (_a: string, s: string) => require('node:crypto').createHash('sha256').update(s).digest('base64'),
}));

// Phase 7 Task 2: the pieces both store logins share.
test('parseRedirect extracts code from a custom-scheme redirect; any other URL is not the redirect', () => {
  expect(parseRedirect('appie://login-exit?code=abc123&state=xyz', 'appie://login-exit')).toEqual({ code: 'abc123', state: 'xyz' });
  expect(parseRedirect('https://login.ah.nl/step2', 'appie://login-exit')).toBeNull();
  expect(parseRedirect('com.lidlplus.app://callback?error=access_denied', 'com.lidlplus.app://callback')).toEqual({ error: 'access_denied' });
  expect(parseRedirect('com.lidlplus.app://callback', 'com.lidlplus.app://callback')).toEqual({});
});
test('buildAuthUrl encodes params', () => {
  expect(buildAuthUrl('https://x/auth', { client_id: 'appie', redirect_uri: 'appie://login-exit' })).toBe('https://x/auth?client_id=appie&redirect_uri=appie%3A%2F%2Flogin-exit');
});
test('pkce: an RFC 7636 verifier and its S256 challenge in base64url', async () => {
  const { verifier, challenge } = await pkce();
  expect(verifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
  expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
});
