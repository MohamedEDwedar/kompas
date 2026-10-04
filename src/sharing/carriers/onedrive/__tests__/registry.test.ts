import { makeTestDb } from '@/data/__tests__/testDb';
import { createHousehold } from '../../../household';
import { getHousehold } from '../../../repo';
import { NOW } from '../../../testHelpers';
import { oneDriveCarrier } from '..';

const mockSecrets = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => mockSecrets.get(k) ?? null,
  set: async (k: string, v: string) => { mockSecrets.set(k, v); },
  delete: async (k: string) => { mockSecrets.delete(k); },
}) }));
jest.mock('../../oauth', () => ({ token: jest.fn(async (_p: string, refresh?: boolean) => (refresh ? 'T2' : 'T1')) }));

// The registry's OneDrive: the folder's Graph path lives in share_household.carrier_config (a path, never a token) and the
// token comes from the shared PKCE module.
test('the folder path made by createFolder is kept in carrier_config and used by the next carrier the registry builds', async () => {
  const { db } = makeTestDb();
  await createHousehold(db, 'Thuis', 'Mo', NOW);
  const calls: { url: string; auth: string | null }[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, auth: new Headers(init.headers).get('Authorization') });
    if (url.endsWith('/me/drive/root/children')) return new Response(JSON.stringify({ id: 'F1' }), { status: 201 });
    return new Response(JSON.stringify({ value: [] }), { status: 200 });
  }) as unknown as typeof fetch;
  await oneDriveCarrier(db, f).createFolder();
  expect(JSON.parse((await getHousehold(db))!.carrierConfig ?? '{}')).toEqual({ base: '/me/drive/items/F1' });
  expect(await oneDriveCarrier(db, f).list('members/')).toEqual([]);
  expect(calls.at(-1)!.url).toContain('/me/drive/items/F1:/members:/children');
  expect(calls.every((c) => c.auth === 'Bearer T1')).toBe(true);
});
