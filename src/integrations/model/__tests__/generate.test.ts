import { z } from 'zod';
import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import { generate, ModelError, registerProvider, setTaskConfig, system, user, type ModelMessage, type ModelProvider, type ProviderReply, type ProviderRequest } from '..';

// The provider-neutral half of generate(): config and key, the JSON instruction, parsing, validation, the one retry,
// and the llm_calls row. A scripted adapter stands in for the provider (its preset's `api` is `script`).
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'nokey' || id === 'custom' ? null : 'sk-test') }));
jest.mock('../../../../config/providers.json', () => [
  { id: 'scripted', displayName: 'Scripted', api: 'script', base_url: 'https://s/v1', key_hint: '', policy_url: '', models_endpoint: false, recommended: { text: ['chat'], vision: ['eye'] }, price_per_m_tokens: null },
  { id: 'custom', displayName: 'Custom', api: 'script', base_url: '', key_hint: '', policy_url: '', models_endpoint: false, recommended: { text: [], vision: [] }, price_per_m_tokens: null },
  { id: 'nokey', displayName: 'No key', api: 'script', base_url: 'https://n/v1', key_hint: '', policy_url: '', models_endpoint: false, recommended: { text: [], vision: [] }, price_per_m_tokens: null },
]);

const seen: ProviderRequest[] = [];
let replies: (ProviderReply | Error)[] = [];
const script: ModelProvider = {
  api: 'script',
  generate: async (req) => {
    seen.push(req);
    const r = replies[Math.min(seen.length - 1, replies.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  },
  listModels: async () => ['eye-1'],
};
registerProvider(script);
beforeEach(() => { seen.length = 0; replies = []; });

async function db(providerId = 'scripted') {
  const d = makeTestDb().db;
  await setTaskConfig(d, 'default', { providerId, baseUrl: 'https://s/v1', model: 'chat-1' });
  return d;
}
const Rows = z.array(z.object({ k: z.string() }));
const say = (text: string): ProviderReply => ({ text, usage: { input: 3, output: 2 } });

test('text output: the messages go out unchanged and the reply text comes back with the model and provider', async () => {
  replies = [say('hallo')];
  const msgs: ModelMessage[] = [system('s'), user('u')];
  const r = await generate(await db(), { task: 'chat', promptVersion: 'chat@v2', messages: msgs, output: 'text', maxTokens: 50 });
  expect(r).toEqual(expect.objectContaining({ text: 'hallo', retried: false, model: 'chat-1', provider: 'scripted', usage: { input: 3, output: 2 } }));
  expect(seen[0]).toEqual({ baseUrl: 'https://s/v1', apiKey: 'sk-test', model: 'chat-1', messages: msgs, tools: undefined, json: false, maxTokens: 50 });
});

test('JSON output: the instruction rides on the last text, a fenced reply is unwrapped and validated', async () => {
  replies = [say('```json\n[{"k":"a"}]\n```')];
  const r = await generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [system('s'), user('u')], output: { json: Rows } });
  expect(r.data).toEqual([{ k: 'a' }]);
  expect(seen[0].json).toBe(true);
  expect(seen[0].maxTokens).toBe(2048);
  expect(seen[0].messages[1]).toEqual(user('u\nReturn only JSON. No prose, no markdown fences.'));
});

test('JSON output on a message with an image: the instruction is one more text part', async () => {
  replies = [say('[]')];
  const image = { type: 'image' as const, mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA' };
  await generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [{ role: 'user', parts: [{ type: 'text', text: 'Lees.' }, image] }], output: { json: Rows } });
  expect(seen[0].messages[0].parts).toEqual([{ type: 'text', text: 'Lees.' }, image, { type: 'text', text: 'Return only JSON. No prose, no markdown fences.' }]);
});

test('invalid output is retried once, quoting the failure; the second failure throws invalid-output or schema', async () => {
  replies = [say('nope'), say('[{"k":"b"}]')];
  const ok = await generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [user('u')], output: { json: Rows } });
  expect(ok).toEqual(expect.objectContaining({ data: [{ k: 'b' }], retried: true }));
  expect(seen[1].messages.slice(-2)).toEqual([{ role: 'assistant', parts: [{ type: 'text', text: 'nope' }] }, user('Your previous output failed: invalid-json: nope. Return corrected JSON only.')]);

  seen.length = 0;
  replies = [say('nope')];
  await expect(generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [user('u')], output: { json: Rows } })).rejects.toMatchObject({ code: 'invalid-output' });
  seen.length = 0;
  replies = [say('{"k":1}')];
  await expect(generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [user('u')], output: { json: Rows } })).rejects.toMatchObject({ code: 'schema' });
  expect(seen).toHaveLength(2);
});

test('checked text output (a length limit): valid text passes, too long is retried once, then schema', async () => {
  const Short = z.string().trim().max(10);
  replies = [say('  kort  ')];
  expect((await generate(await db(), { task: 'storeInsight', promptVersion: 'v', messages: [user('u')], output: { text: Short } })).text).toBe('kort');
  expect(seen[0].json).toBe(false);
  expect(seen[0].messages[0]).toEqual(user('u'));
  seen.length = 0;
  replies = [say('veel te lange zin'), say('korter')];
  const r = await generate(await db(), { task: 'storeInsight', promptVersion: 'v', messages: [user('u')], output: { text: Short } });
  expect(r).toEqual(expect.objectContaining({ text: 'korter', retried: true }));
  expect((seen[1].messages[2].parts[0] as { text: string }).text).toMatch(/^Your previous output failed: schema: .*Return corrected text only\.$/s);
  replies = [say('veel te lange zin')];
  await expect(generate(await db(), { task: 'storeInsight', promptVersion: 'v', messages: [user('u')], output: { text: Short } })).rejects.toMatchObject({ code: 'schema' });
});

test('tool calls come back neutral; the tools go to the adapter as given', async () => {
  replies = [{ text: '', toolCalls: [{ id: 'c1', name: 'get_goals', arguments: '{}' }] }];
  const tools = [{ name: 'get_goals', description: 'd', parameters: { type: 'object' } }];
  const r = await generate(await db(), { task: 'chat', promptVersion: 'v', messages: [user('u')], output: 'text', tools });
  expect(r.toolCalls).toEqual([{ id: 'c1', name: 'get_goals', arguments: '{}' }]);
  expect(seen[0].tools).toBe(tools);
});

test('one llm_calls row per request: ok with usage, a failed call with its error', async () => {
  const d = await db();
  replies = [say('nope'), say('[]')];
  await generate(d, { task: 'categorise', promptVersion: 'categorise@v3', messages: [user('u')], output: { json: Rows } });
  replies = [new ModelError('rate-limit')];
  await expect(generate(d, { task: 'mailTask', promptVersion: 'mailTask@v4', messages: [user('u')], output: 'text' })).rejects.toMatchObject({ code: 'rate-limit' });
  const rows = (await d.select().from(llmCalls)).map(({ task, provider, model, promptVersion, inputTokens, outputTokens, ok, error }) => ({ task, provider, model, promptVersion, inputTokens, outputTokens, ok, error }));
  expect(rows).toEqual([
    { task: 'categorise', provider: 'scripted', model: 'chat-1', promptVersion: 'categorise@v3', inputTokens: 3, outputTokens: 2, ok: 1, error: null },
    { task: 'mailTask', provider: 'scripted', model: 'chat-1', promptVersion: 'mailTask@v4', inputTokens: null, outputTokens: null, ok: 0, error: 'Error: rate-limit' },
  ]);
});

test('not configured: no model for the task, or a hosted provider without a key; a custom endpoint needs none', async () => {
  await expect(generate(makeTestDb().db, { task: 'chat', promptVersion: 'v', messages: [], output: 'text' })).rejects.toMatchObject({ code: 'not-configured' });
  await expect(generate(await db('nokey'), { task: 'chat', promptVersion: 'v', messages: [], output: 'text' })).rejects.toEqual(new ModelError('not-configured', 'key'));
  replies = [say('ok')];
  expect((await generate(await db('custom'), { task: 'chat', promptVersion: 'v', messages: [], output: 'text' })).text).toBe('ok');
  expect(seen).toHaveLength(1);
});

test('JSON output: a lone array wrapped in an object (json_object mode) is unwrapped; other shapes are not', async () => {
  const ask = async (text: string, schema: z.ZodTypeAny = Rows) => {
    seen.length = 0;
    replies = [say(text)];
    return generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [user('u')], output: { json: schema } });
  };
  expect((await ask('{"items":[{"k":"a"}]}')).data).toEqual([{ k: 'a' }]);
  expect((await ask('[{"k":"a"}]')).data).toEqual([{ k: 'a' }]);
  await expect(ask('{"a":[{"k":"a"}],"b":[{"k":"b"}]}')).rejects.toMatchObject({ code: 'schema' });
  expect((await ask('{"items":[1]}', z.object({ items: z.array(z.number()) }))).data).toEqual({ items: [1] });
});
