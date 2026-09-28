import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import {
  classifierKey,
  classifierKeyRefused,
  classifierReady,
  forgetClassifierKey,
  KEY_REFUSED,
  normalizeKey,
  saveClassifierKey,
  usableClassifierKey,
} from '@/integrations/classifier';

// Installed phones keep working: the key stays in the keystore entry the TypeSafe client used (`llm.key.typesafe`,
// via llm/secrets under id `typesafe`), and a refusal stays in the setting `mailTriage.keyRefused`.

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockStore.delete(k); },
}));
beforeEach(() => mockStore.clear());

test('a key an installed phone already holds (llm.key.typesafe) is read as the classifier key', async () => {
  mockStore.set('llm.key.typesafe', 'ts-live-abcdef123456');
  expect(await classifierKey()).toBe('ts-live-abcdef123456');
});

test('a refusal an installed phone already holds (mailTriage.keyRefused) still counts', async () => {
  const { db } = makeTestDb();
  mockStore.set('llm.key.typesafe', 'ts-key');
  expect(await classifierReady(db)).toBe(true);
  await setSetting(db, 'mailTriage.keyRefused', true);
  expect(KEY_REFUSED).toBe('mailTriage.keyRefused');
  expect(await classifierKeyRefused(db)).toBe(true);
  expect(await usableClassifierKey(db)).toBeNull();
  expect(await classifierReady(db)).toBe(false);
});

test('saving writes the same keystore entry and clears the refusal; forgetting removes both', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'mailTriage.keyRefused', true);
  await saveClassifierKey(db, 'ts-new-key-1234');
  expect([...mockStore]).toEqual([['llm.key.typesafe', 'ts-new-key-1234']]);
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(false);
  expect(await usableClassifierKey(db)).toBe('ts-new-key-1234');
  await setSetting(db, 'mailTriage.keyRefused', true);
  await forgetClassifierKey(db);
  expect(mockStore.size).toBe(0);
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(false);
  expect(await classifierReady(db)).toBe(false);
});

test('normalizeKey trims surrounding whitespace and refuses empty, internal whitespace, control or non-ASCII keys', () => {
  expect(normalizeKey('  ts_live_abc123\n')).toBe('ts_live_abc123');
  expect(normalizeKey('\t\r\n ')).toBeNull();
  expect(normalizeKey('')).toBeNull();
  expect(normalizeKey('ts_live abc')).toBeNull();
  expect(normalizeKey('ts_live\u0007abc')).toBeNull();
  expect(normalizeKey('ts_live_abé')).toBeNull();
  expect(normalizeKey('ts_live_​abc')).toBeNull();
});
