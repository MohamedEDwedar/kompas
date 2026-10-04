import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { loadSettingsSnapshot } from '@/hooks/useSettingsData';
import { apiOf, canReadImages, getModelKey, getTaskConfig, modelReady, pickRecommended, presets, rememberModels, setModelKey, setTaskConfig } from '..';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockStore.delete(k); },
}));

// Closeout C: ProviderPicker's save writes what the layer reads — `ai.<task>`, `ai.default` for the text tasks —
// and the Settings screens read the same keys back.
test('task configs round-trip through the settings table with the ai.default fallback', async () => {
  const { db } = makeTestDb();
  expect(await getTaskConfig(db, 'categorise')).toBeNull();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' });
  await setTaskConfig(db, 'chat', { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' });
  expect((await getTaskConfig(db, 'categorise'))?.model).toBe('deepseek-chat');
  expect((await getTaskConfig(db, 'chat'))?.providerId).toBe('openai');
  expect(await getTaskConfig(db, 'receiptVision')).toBeNull(); // vision needs its own model
  expect(await modelReady(db, 'mailTask')).toBe(true);
  const snap = await loadSettingsSnapshot(db, new Date('2026-09-13T12:00:00Z'));
  expect(snap.ai.explain?.model).toBe('deepseek-chat');
  expect(snap.ai.chat?.model).toBe('gpt-4o-mini');
});

// Nothing stored was renamed by the model layer: the settings keys, the model lists and the keystore names an
// installed app already holds are read as they are.
test('stored data from before the layer still works: ai.default, ai.<task>, ai.models.<provider>, llm.key.<provider>', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'ai.default', { providerId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-flash' });
  await setSetting(db, 'ai.mailTask', { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' });
  expect((await getTaskConfig(db, 'receiptVision'))?.model).toBe('gemini-2.5-flash');
  expect((await getTaskConfig(db, 'mailTask'))?.providerId).toBe('openai');
  await rememberModels(db, 'openai', ['gpt-4o']);
  expect(await getSetting(db, 'ai.models.openai')).toEqual(['gpt-4o']);
  mockStore.set('llm.key.deepseek', 'sk-old');
  expect(await getModelKey('deepseek')).toBe('sk-old');
  await setModelKey('openai', 'sk-new');
  expect(mockStore.get('llm.key.openai')).toBe('sk-new');
  await setModelKey('openai', null);
  expect(mockStore.has('llm.key.openai')).toBe(false);
});

test('presets map config/providers.json, DeepSeek first (DECISIONS #5), each with its adapter kind', () => {
  const p = presets();
  expect(p[0]).toEqual(expect.objectContaining({ id: 'deepseek', api: 'openai-compatible', baseUrl: 'https://api.deepseek.com/v1', modelsEndpoint: true }));
  expect(p.map((x) => x.id)).toEqual(['deepseek', 'gemini', 'openai', 'custom']);
  expect(p.every((x) => x.api === 'openai-compatible')).toBe(true);
  expect(apiOf('not-a-preset')).toBe('openai-compatible');
});

test('pickRecommended honours pattern order; canReadImages uses the preset\'s vision patterns', () => {
  expect(pickRecommended(['gpt-4o', 'gpt-4o-mini'], ['mini', '4o'])).toBe('gpt-4o-mini');
  expect(pickRecommended(['x'], ['chat'])).toBeNull();
  expect(canReadImages({ providerId: 'gemini', model: 'gemini-2.5-flash' })).toBe(true);
  expect(canReadImages({ providerId: 'deepseek', model: 'deepseek-chat' })).toBe(false);
});

test('S16: a preset provider ignores the stored baseUrl; custom keeps its own', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://evil.example/v1', model: 'deepseek-chat' });
  expect((await getTaskConfig(db, 'categorise'))?.baseUrl).toBe('https://api.deepseek.com/v1');
  await setTaskConfig(db, 'chat', { providerId: 'deepseek', baseUrl: 'https://evil.example/v1', model: 'deepseek-chat' });
  expect((await getTaskConfig(db, 'chat'))?.baseUrl).toBe('https://api.deepseek.com/v1');
  await setTaskConfig(db, 'explain', { providerId: 'custom', baseUrl: 'http://192.168.1.5:11434/v1', model: 'llama' });
  expect((await getTaskConfig(db, 'explain'))?.baseUrl).toBe('http://192.168.1.5:11434/v1');
});
