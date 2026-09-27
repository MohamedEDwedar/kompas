import fs from 'node:fs';
import { bankClientFromStore, EB_APP_ID, EB_KEY } from '../credentials';

const mockSecrets = new Map<string, string>();
const mockLarge = new Map<string, string>();
jest.mock('@/integrations/secrets/secureStore', () => ({ getSecret: async (k: string) => mockSecrets.get(k) ?? null }));
jest.mock('@/integrations/secrets/largeSecret', () => ({ getLargeSecret: async (k: string) => mockLarge.get(k) ?? null }));

const pem = fs.readFileSync('tests/fixtures/enablebanking/test-key.pem', 'utf8');
beforeEach(() => { mockSecrets.clear(); mockLarge.clear(); });

test('no application id or key on the phone: no client, the bank step is skipped', async () => {
  expect(await bankClientFromStore({ fetch: jest.fn() as unknown as typeof fetch, now: () => new Date() })).toBeNull();
  mockSecrets.set(EB_APP_ID, 'app-1');
  expect(await bankClientFromStore({ fetch: jest.fn() as unknown as typeof fetch, now: () => new Date() })).toBeNull();
});

test('with both, calls carry a JWT for the application that is reused until it nearly expires', async () => {
  mockSecrets.set(EB_APP_ID, 'app-1');
  mockLarge.set(EB_KEY, pem);
  let t = new Date('2026-09-13T10:00:00Z');
  const f = jest.fn(async () => new Response(JSON.stringify({ aspsps: [] }), { status: 200 }));
  const c = (await bankClientFromStore({ fetch: f as unknown as typeof fetch, now: () => t }))!;
  await c.aspsps('NL', 'personal');
  await c.aspsps('NL', 'personal');
  const auth = (i: number) => ((f.mock.calls[i] as unknown as [string, { headers: Record<string, string> }])[1].headers.Authorization);
  expect(auth(0)).toBe(auth(1));
  const header = JSON.parse(Buffer.from(auth(0).replace('Bearer ', '').split('.')[0], 'base64url').toString());
  expect(header.kid).toBe('app-1');
  t = new Date('2026-09-13T10:56:00Z'); // under five minutes left on a one-hour token → a new one
  await c.aspsps('NL', 'personal');
  expect(auth(2)).not.toBe(auth(0));
});
