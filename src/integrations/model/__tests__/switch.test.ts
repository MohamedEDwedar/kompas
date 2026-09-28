import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import { apiOf, generate, listModels, registerProvider, setTaskConfig, unregisterProvider, user, visionReady, type ModelProvider, type ProviderRequest } from '..';

// The swap path (docs/model.md): a second provider API is one adapter plus a preset naming its `api`. Here Gemini's
// preset says `fake-kind`; a fake adapter registered for that kind answers for it, while DeepSeek stays on the
// OpenAI-compatible adapter. Callers and generate() do not change.
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk-test' }));
jest.mock('../../../../config/providers.json', () => {
  const real = jest.requireActual('../../../../config/providers.json') as { id: string }[];
  return real.map((p) => (p.id === 'gemini' ? { ...p, api: 'fake-kind' } : p));
});

const sent: ProviderRequest[] = [];
const fake: ModelProvider = {
  api: 'fake-kind',
  generate: async (req) => { sent.push(req); return { text: `fake says hi to ${req.model}`, usage: { input: 1, output: 1 } }; },
  listModels: async (baseUrl, apiKey) => [`${apiKey}@${baseUrl}`, 'gemini-2.5-flash'],
};
beforeAll(() => registerProvider(fake));
afterAll(() => unregisterProvider('fake-kind'));

const GEMINI = { providerId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-pro' };

test('the preset\'s api value picks the adapter: gemini goes to the fake kind, deepseek to the OpenAI-compatible one', async () => {
  expect(apiOf('gemini')).toBe('fake-kind');
  expect(apiOf('deepseek')).toBe('openai-compatible');
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', GEMINI);
  await setTaskConfig(db, 'chat', { providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' });
  const urls: string[] = [];
  const fetchImpl = (async (u: string) => { urls.push(u); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'openai-compatible says hi' } }] }) }; }) as unknown as typeof fetch;

  const viaFake = await generate(db, { task: 'explain', promptVersion: 'explain@v2', messages: [user('hoi')], output: 'text' }, { fetchImpl });
  expect(viaFake.text).toBe('fake says hi to gemini-2.5-pro');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toEqual(expect.objectContaining({ baseUrl: GEMINI.baseUrl, apiKey: 'sk-test', messages: [user('hoi')] }));
  expect(urls).toEqual([]);

  const viaOpenAi = await generate(db, { task: 'chat', promptVersion: 'chat@v2', messages: [user('hoi')], output: 'text' }, { fetchImpl });
  expect(viaOpenAi.text).toBe('openai-compatible says hi');
  expect(urls).toHaveLength(1);
  expect(urls[0].startsWith('https://api.deepseek.com/v1/')).toBe(true);
  expect((await db.select().from(llmCalls)).map((r) => [r.task, r.provider, r.ok])).toEqual([['explain', 'gemini', 1], ['chat', 'deepseek', 1]]);
});

test('model lists go through the same adapter', async () => {
  expect(await listModels('gemini', 'https://g/v1', 'k')).toEqual(['k@https://g/v1', 'gemini-2.5-flash']);
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', { ...GEMINI, model: 'gemini-pro-text' });
  expect(await visionReady(db)).toEqual({ ok: false, suggestion: { providerId: 'gemini', model: 'gemini-2.5-flash' } });
});
