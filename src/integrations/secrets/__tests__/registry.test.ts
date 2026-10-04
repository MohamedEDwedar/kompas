test('a fake store chosen by config is what callers get', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock('../../../../config/secrets.json', () => ({ store: 'memory', large: 'memory' }));
    const { secretStore, largeSecretStore } = require('../registry');
    const s = secretStore();
    await s.set('k', 'v');
    expect(await s.get('k')).toBe('v');
    await s.delete('k');
    expect(await s.get('k')).toBeNull();
    await s.delete('missing');
    const l = largeSecretStore();
    await l.put('n', 'big');
    expect(await l.get('n')).toBe('big');
    await l.delete('n');
    expect(await l.get('n')).toBeNull();
  });
});

test('an unknown adapter id in the config throws', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock('../../../../config/secrets.json', () => ({ store: 'nope', large: 'memory' }));
    const { secretStore } = require('../registry');
    expect(() => secretStore()).toThrow(/unknown secret store/);
  });
});

test('the keystore adapter maps a thrown vendor error to SecretStoreError', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock('expo-secure-store', () => ({ getItemAsync: async () => { throw new Error('keystore locked'); }, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
    const { keystore } = require('../providers/keystore');
    await expect(keystore.get('x')).rejects.toMatchObject({ name: 'SecretStoreError', kind: 'failed' });
  });
});

test('the keystore adapter passes no options, as before', async () => {
  await jest.isolateModulesAsync(async () => {
    const calls: unknown[][] = [];
    jest.doMock('expo-secure-store', () => ({ getItemAsync: async (...a: unknown[]) => { calls.push(a); return 'v'; }, setItemAsync: async (...a: unknown[]) => { calls.push(a); }, deleteItemAsync: async (...a: unknown[]) => { calls.push(a); } }));
    const { keystore } = require('../providers/keystore');
    await keystore.get('a'); await keystore.set('b', 'c'); await keystore.delete('d');
    expect(calls).toEqual([['a'], ['b', 'c'], ['d']]);
  });
});

// legacy value reads: a session written by the old code is read by the new keeper
test('a Lidl session stored under the old key is still found', async () => {
  const { createMemory } = require('../providers/memory');
  const mem = createMemory({ 'lidl.refreshToken': 'rt-old' });
  const { createTokenKeeper } = require('@/integrations/receipts/storeAuth');
  const k = createTokenKeeper({ sourceId: 'lidl', secrets: mem, db: () => ({}) as never, refresh: async () => ({ accessToken: 'a', refreshToken: 'rt-new', expiresIn: 3600 }) });
  expect(await k.withAccess(async (t: string) => t)).toBe('a');
  expect(await mem.get('lidl.refreshToken')).toBe('rt-new');
});

// The web build has no keystore: a write fails loud (as before the conversion), a read finds nothing.
test('the web keystore refuses a write with SecretStoreError(unavailable); reads give null; delete is a no-op', async () => {
  const { keystore } = require('../providers/keystore/index.web');
  await expect(keystore.set('k', 'v')).rejects.toMatchObject({ name: 'SecretStoreError', kind: 'unavailable' });
  expect(await keystore.get('k')).toBeNull();
  await expect(keystore.delete('k')).resolves.toBeUndefined();
});
