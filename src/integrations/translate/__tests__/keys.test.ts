import { makeTestDb } from '@/data/__tests__/testDb';
import { settings } from '@/data/schema';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockStore.delete(k); },
}));
import { testKey } from '../gate';
import { forgetKey, keyRefused, maskedKey, saveKey, setKeyRefused, usableKey } from '../keys';
import { charsThisMonth } from '../usage';

const KEY = 'AIza-made-up-key_1234';
const NOW = new Date('2026-10-10T09:00:00Z');
beforeEach(() => mockStore.clear());

test('the key is stored in the keystore only, never in settings', async () => {
  const { db } = makeTestDb();
  expect(await usableKey(db)).toBeNull();
  expect(await saveKey(db, `  ${KEY}  `)).toBe(true);
  expect([...mockStore]).toEqual([['llm.key.google-translate', KEY]]);
  expect(JSON.stringify(await db.select().from(settings))).not.toContain(KEY);
  expect(await usableKey(db)).toBe(KEY);
});
test('text that is not a key is refused and stores nothing', async () => {
  const { db } = makeTestDb();
  for (const raw of ['', '   ', 'two words', 'sleutel\u200B1', 'clé']) expect([raw, await saveKey(db, raw)]).toEqual([raw, false]);
  expect(mockStore.size).toBe(0);
});
test('a refused key is not usable until a new one is saved; forgetting clears both', async () => {
  const { db } = makeTestDb();
  await saveKey(db, KEY);
  await setKeyRefused(db, true);
  expect([await keyRefused(db), await usableKey(db)]).toEqual([true, null]);
  await saveKey(db, 'AIza-another-key');
  expect(await usableKey(db)).toBe('AIza-another-key');
  await setKeyRefused(db, true);
  await forgetKey(db);
  expect([await usableKey(db), await keyRefused(db), mockStore.size]).toEqual([null, false, 0]);
});
test('the screen gets the last four characters, and of a short key none', async () => {
  const { db } = makeTestDb();
  expect(await maskedKey()).toBeNull();
  await saveKey(db, KEY);
  expect(await maskedKey()).toBe('•••• 1234');
  await saveKey(db, 'abcd');
  expect(await maskedKey()).toBe('••••');
});

describe('Test translation', () => {
  test('sends the one constant text, counts its characters and lifts a remembered refusal', async () => {
    const { db } = makeTestDb();
    await saveKey(db, KEY);
    await setKeyRefused(db, true); // refused for billing, say: the owner put it right and tests again, without pasting the key
    const calls = newCalls();
    expect(await testKey(db, { fetchImpl: translateFetch({ google: { translate: () => 'Rent September' } }, calls), now: NOW })).toBe('ok');
    expect(calls.google.map((c) => [c.q, c.target])).toEqual([[['Huur september'], 'en']]);
    expect(await charsThisMonth(db, NOW)).toBe('Huur september'.length);
    expect(await usableKey(db)).toBe(KEY);
  });
  test('a refused key is remembered; a daily cap, a busy server or no network is not a refusal', async () => {
    const { db } = makeTestDb();
    await saveKey(db, KEY);
    const run = (google: object) => testKey(db, { fetchImpl: translateFetch({ google }), now: NOW });
    expect([await run({ status: 403, message: 'Daily Limit Exceeded' }), await keyRefused(db)]).toEqual(['rate-limit', false]);
    expect([await run({ status: 503 }), await keyRefused(db)]).toEqual(['network', false]);
    expect([await run({ status: 400, message: 'Invalid Value' }), await keyRefused(db)]).toEqual(['network', false]);
    expect([await run({ status: 403, message: 'API key not valid.' }), await keyRefused(db)]).toEqual(['auth', true]);
    expect(await charsThisMonth(db, NOW)).toBe(0); // only a request that succeeded counts
  });
  test('a test that times out counts its characters: Google may have billed it', async () => {
    const { db } = makeTestDb();
    await saveKey(db, KEY);
    jest.useFakeTimers();
    try {
      const hang = ((_u: string, init: RequestInit) => new Promise((_res, rej) => { init.signal?.addEventListener('abort', () => rej(new Error('aborted'))); })) as unknown as typeof fetch;
      const p = testKey(db, { fetchImpl: hang, now: NOW });
      await jest.advanceTimersByTimeAsync(10_000);
      expect(await p).toBe('network');
    } finally {
      jest.useRealTimers();
    }
    expect(await charsThisMonth(db, NOW)).toBe('Huur september'.length);
  });
  test('without a key there is no request', async () => {
    const { db } = makeTestDb();
    const f = jest.fn() as unknown as typeof fetch;
    expect(await testKey(db, { fetchImpl: f })).toBe('auth');
    expect(f).not.toHaveBeenCalled();
  });
});
