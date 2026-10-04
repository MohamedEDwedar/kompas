import { aggregatorFromStore } from '../credentials';
import { applicationInfo, hasApplication, saveApplication } from '../connect';
import { secretKey } from '@/integrations/secrets/keys';
import { makeFake } from '../providers/fake';
import type { BankAggregator, BankDeps, Credentials } from '../types';

// A second aggregator with a different credential shape (client id + secret + a large certificate), living only
// in this test: the neutral code (store, save, info, sync wiring) must work with zero changes outside the adapter.
const mockSecrets = new Map<string, string>();
const mockLarge = new Map<string, string>();
const mockWrites: string[] = [];
const mockFail = { get: false };
jest.mock('@/integrations/secrets/registry', () => ({
  secretStore: () => ({
    get: async (k: string) => { if (mockFail.get) throw new Error('keystore locked'); return mockSecrets.get(k) ?? null; },
    set: async (k: string, v: string) => { mockWrites.push(k); mockSecrets.set(k, v); },
  }),
  largeSecretStore: () => ({
    get: async (k: string) => mockLarge.get(k) ?? null,
    put: async (k: string, v: string) => { mockWrites.push(k); mockLarge.set(k, v); },
  }),
}));

const verify = jest.fn(async (_c: Credentials) => {});
let mockDeps: BankDeps | null = null;
jest.mock('../registry', () => ({
  ...jest.requireActual('../registry'),
  defaultAggregator: (deps: BankDeps) => { mockDeps = deps; return mockAgg(); },
}));
function mockAgg(): BankAggregator {
  return {
    ...makeFake().agg,
    id: 'tink', storagePrefix: 'tink',
    credentialSpec: { copy: { title: 't', cardTitle: 'c', help: 'h' }, fields: [
      { id: 'clientId', key: 'clientId', label: 'client-id', secret: false },
      { id: 'clientSecret', key: 'clientSecret', label: 'client-secret', secret: true },
      { id: 'cert', key: 'cert', label: 'certificate', secret: true, large: true, keepWhenEmpty: true },
    ] },
    verifyCredentials: verify,
  };
}
const deps = { fetch: jest.fn() as unknown as typeof fetch, now: () => new Date() };

beforeEach(() => { mockSecrets.clear(); mockLarge.clear(); mockWrites.length = 0; mockFail.get = false; verify.mockClear(); });

test('save verifies the trimmed values, then writes large fields first under the aggregator prefix', async () => {
  await saveApplication({ clientId: ' c1 ', clientSecret: 's1 ', cert: 'CERT' }, deps);
  expect(verify).toHaveBeenCalledWith({ clientId: 'c1', clientSecret: 's1', cert: 'CERT' });
  expect(mockWrites).toEqual(['tink.cert', 'tink.clientId', 'tink.clientSecret']);
  expect([mockSecrets.get('tink.clientId'), mockSecrets.get('tink.clientSecret'), mockLarge.get('tink.cert')]).toEqual(['c1', 's1', 'CERT']);
  expect(await hasApplication()).toBe(true);
  expect(await applicationInfo()).toEqual({ configured: true, appId: 'c1', appIdShort: 'c1' });
});

test('an empty keepWhenEmpty field keeps the saved value and is verified with it; others are replaced', async () => {
  await saveApplication({ clientId: 'c1', clientSecret: 's1', cert: 'CERT' }, deps);
  mockWrites.length = 0;
  await saveApplication({ clientId: 'c2', clientSecret: 's2', cert: '  ' }, deps);
  expect(verify).toHaveBeenLastCalledWith({ clientId: 'c2', clientSecret: 's2', cert: 'CERT' });
  expect(mockWrites).toEqual(['tink.clientId', 'tink.clientSecret']);
});

test('a refused verification stores nothing', async () => {
  verify.mockRejectedValueOnce(new Error('bad-key'));
  await expect(saveApplication({ clientId: 'c1', clientSecret: 's1', cert: 'CERT' }, deps)).rejects.toThrow('bad-key');
  expect(mockWrites).toEqual([]);
});

test('the aggregator from the store hands its credentials back by field id; one missing field means not set up', async () => {
  mockSecrets.set('tink.clientId', 'c1');
  mockSecrets.set('tink.clientSecret', 's1');
  expect(await aggregatorFromStore(deps)).toBeNull();
  mockLarge.set('tink.cert', 'CERT');
  expect(await aggregatorFromStore(deps)).not.toBeNull();
  expect(await mockDeps!.credentials!()).toEqual({ clientId: 'c1', clientSecret: 's1', cert: 'CERT' });
});

test('a keystore failure reading a field is not "not set up": the sync/connect paths see the error, the UI info stays tolerant', async () => {
  mockSecrets.set('tink.clientId', 'c1');
  mockFail.get = true;
  await expect(aggregatorFromStore(deps)).rejects.toThrow('keystore locked');
  expect(await applicationInfo()).toEqual({ configured: false, appId: '', appIdShort: '' });
});

test('session refs follow the aggregator prefix; Enable Banking keeps its stored strings', () => {
  expect(secretKey.bankSession('tink', 's')).toBe('tink.session.s');
  expect(secretKey.bankSession('eb', 's')).toBe('eb.session.s');
  expect(secretKey.bankCredential('eb', 'applicationId')).toBe('eb.applicationId');
  expect(secretKey.bankCredential('eb', 'key')).toBe('eb.key');
});
