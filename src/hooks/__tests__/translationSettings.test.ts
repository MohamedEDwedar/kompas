import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { settings, shareMembers } from '@/data/schema';
import { setKeyState, translateConfig } from '@/integrations/translate';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async (id: string, k: string | null) => { if (k) mockKeys.set(id, k); else mockKeys.delete(id); } }));
import { forgetTranslation, loadTranslationState } from '../useTranslationSettings';

const NOW = new Date('2026-10-10T09:00:00Z');
const KEY = 'AIza-made-up-key_1234';
const EMPTY = { on: false, mode: 'mine', masked: null, key: 'new', used: 0, usedUp: false, names: [], household: false, modelRefused: null };
beforeEach(() => mockKeys.clear());

test('nothing set up: off, no key, no names, nothing used', async () => {
  expect(await loadTranslationState(makeTestDb().db, NOW)).toEqual(EMPTY);
});

test('the page gets the last four characters of the key and never the key', async () => {
  const { db } = makeTestDb();
  mockKeys.set('google-translate', KEY);
  await setKeyState(db, 'works');
  await setSetting(db, 'translate.chars.2026-10', 12_400);
  await setSetting(db, 'translate.names', ['Noor de Wit', 'نور دي ويت']);
  await db.insert(shareMembers).values({ id: 'a', name: 'Yusuf', color: 'c1', publicKey: 'k', joinedAt: 't' });
  const s = await loadTranslationState(db, NOW);
  expect(s).toEqual({ ...EMPTY, on: true, masked: '•••• 1234', key: 'works', used: 12_400, names: ['Noor de Wit', 'نور دي ويت'], household: true });
  expect(JSON.stringify(s)).not.toContain(KEY);
});

test('"on" says that something can really be translated: a key that worked, the switch on, a list that can be read', async () => {
  const { db } = makeTestDb();
  const on = async () => (await loadTranslationState(db, NOW)).on;
  await setKeyState(db, 'works');
  expect(await on()).toBe(false); // no key in the keystore, whatever the setting says
  mockKeys.set('google-translate', KEY);
  expect(await on()).toBe(true);
  for (const state of ['new', 'refused'] as const) {
    await setKeyState(db, state);
    expect([state, await on()]).toEqual([state, false]);
  }
  await setKeyState(db, 'works');
  await setSetting(db, 'translate.mode', 'original');
  expect(await on()).toBe(false);
  await setSetting(db, 'translate.mode', 'mine');
  await db.insert(settings).values({ key: 'translate.names', value: '["Noor","Emr', updatedAt: 't' });
  expect(await loadTranslationState(db, NOW)).toMatchObject({ on: false, names: null });
});

test('the limit of the month: the stop the sentences name is the stop the code uses', async () => {
  const { db } = makeTestDb();
  expect([translateConfig().monthlyStopChars, translateConfig().monthlyFreeChars]).toEqual([450_000, 500_000]);
  await setSetting(db, 'translate.chars.2026-10', 449_900);
  expect((await loadTranslationState(db, NOW)).usedUp).toBe(false);
  await setSetting(db, 'translate.chars.2026-10', 449_901);
  expect((await loadTranslationState(db, NOW)).usedUp).toBe(true);
});

test('S-28: "Remove key and names" takes the key first, then the names, a damaged list included; the switch and the count stay', async () => {
  const { db } = makeTestDb();
  mockKeys.set('google-translate', KEY);
  await setKeyState(db, 'works');
  await setSetting(db, 'translate.chars.2026-10', 12_400);
  await setSetting(db, 'translate.names', ['Noor de Wit']);
  await forgetTranslation(db);
  expect([mockKeys.size, await getSetting(db, 'translate.names')]).toEqual([0, []]);
  expect(await loadTranslationState(db, NOW)).toEqual({ ...EMPTY, used: 12_400 });
  await db.insert(settings).values({ key: 'translate.names', value: '["Noor","Emr', updatedAt: 't' }).onConflictDoUpdate({ target: settings.key, set: { value: '["Noor","Emr' } });
  await forgetTranslation(db);
  expect((await loadTranslationState(db, NOW)).names).toEqual([]);
});
