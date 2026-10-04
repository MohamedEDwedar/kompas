import { aggregatorFromStore } from '../credentials';

const EB_APP_ID = 'eb.applicationId';
const EB_KEY = 'eb.key';
import { testKeyPem } from '@/test-utils/testKeys';

const mockSecrets = new Map<string, string>();
const mockLarge = new Map<string, string>();
jest.mock('@/integrations/secrets/secureStore', () => ({ getSecret: async (k: string) => mockSecrets.get(k) ?? null }));
jest.mock('@/integrations/secrets/largeSecret', () => ({ getLargeSecret: async (k: string) => mockLarge.get(k) ?? null }));

const pem = testKeyPem;
beforeEach(() => { mockSecrets.clear(); mockLarge.clear(); });

test('no application id or key on the phone: no aggregator, the bank step is skipped', async () => {
  expect(await aggregatorFromStore({ fetch: jest.fn() as unknown as typeof fetch, now: () => new Date() })).toBeNull();
  mockSecrets.set(EB_APP_ID, 'app-1');
  expect(await aggregatorFromStore({ fetch: jest.fn() as unknown as typeof fetch, now: () => new Date() })).toBeNull();
});

test('with both, calls carry a JWT for the application that is reused until it nearly expires', async () => {
  mockSecrets.set(EB_APP_ID, 'app-1');
  mockLarge.set(EB_KEY, pem);
  let t = new Date('2026-09-13T10:00:00Z');
  const f = jest.fn(async () => new Response(JSON.stringify({ aspsps: [] }), { status: 200 }));
  const c = (await aggregatorFromStore({ fetch: f as unknown as typeof fetch, now: () => t }))!;
  await c.listBanks('NL');
  await c.listBanks('NL');
  const auth = (i: number) => ((f.mock.calls[i] as unknown as [string, { headers: Record<string, string> }])[1].headers.Authorization);
  expect(auth(0)).toBe(auth(1));
  const header = JSON.parse(Buffer.from(auth(0).replace('Bearer ', '').split('.')[0], 'base64url').toString());
  expect(header.kid).toBe('app-1');
  t = new Date('2026-09-13T10:56:00Z'); // under five minutes left on a one-hour token → a new one
  await c.listBanks('NL');
  expect(auth(2)).not.toBe(auth(0));
});
