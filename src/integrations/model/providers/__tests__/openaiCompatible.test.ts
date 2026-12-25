import { z } from 'zod';
import { makeTestDb } from '@/data/__tests__/testDb';
import { assistant, generate, listModels, setTaskConfig, toolResult, user, type ModelMessage } from '../..';

// The OpenAI-compatible adapter's wire format (the byte-level proof per task is wire.test.ts).
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk-test' }));
const okJson = (content: string) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) });
const Schema = z.array(z.object({ merchant_key: z.string(), category: z.string(), confidence: z.number() }));

async function db() { const d = makeTestDb().db; await setTaskConfig(d, 'categorise', { providerId: 'custom', baseUrl: 'https://x/v1', model: 'm' }); return d; }

test('POST {base}/chat/completions with temperature 0, the bearer key and response_format for JSON', async () => {
  const calls: { url: string; headers: unknown; body: Record<string, unknown> }[] = [];
  const fetchImpl = (async (url: string, init: { headers: unknown; body: string }) => { calls.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return okJson('[{"merchant_key":"name:X","category":"Groceries","confidence":0.9}]'); }) as unknown as typeof fetch;
  const r = await generate(await db(), { task: 'categorise', promptVersion: 'categorise@v1', messages: [user('hi')], output: { json: Schema } }, { fetchImpl });
  expect(calls[0].url).toBe('https://x/v1/chat/completions');
  expect(calls[0].headers).toEqual({ 'content-type': 'application/json', authorization: 'Bearer sk-test' });
  expect(calls[0].body).toEqual({ model: 'm', messages: [{ role: 'user', content: 'hi\nReturn only JSON. No prose, no markdown fences.' }], temperature: 0, top_p: 1, max_tokens: 2048, response_format: { type: 'json_object' } });
  expect(r.data[0].category).toBe('Groceries');
  expect(r.usage).toEqual({ input: 10, output: 5 });
});

test('401 → auth, 429 → rate-limit, an error naming images → no-vision, other errors and throws → network', async () => {
  const status = (s: number, text = '') => (async () => ({ ok: false, status: s, text: async () => text })) as unknown as typeof fetch;
  const call = async (fetchImpl: typeof fetch) => generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [], output: 'text' }, { fetchImpl });
  await expect(call(status(401, 'bad key'))).rejects.toMatchObject({ code: 'auth' });
  await expect(call(status(429))).rejects.toMatchObject({ code: 'rate-limit' });
  await expect(call(status(400, 'model does not support image input'))).rejects.toMatchObject({ code: 'no-vision' });
  await expect(call(status(500, 'boom'))).rejects.toMatchObject({ code: 'network', message: 'network' });
  await expect(call((async () => { throw new Error('offline'); }) as unknown as typeof fetch)).rejects.toMatchObject({ code: 'network' });
});

// A 200 whose body is not JSON (a captive portal's login page, a proxy's error page) is "not reachable", not a crash.
test('a 200 reply that is not JSON → network', async () => {
  const fetchImpl = (async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token < in JSON'); } })) as unknown as typeof fetch;
  await expect(generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [user('hi')], output: 'text' }, { fetchImpl })).rejects.toMatchObject({ code: 'network' });
});

test('image parts go out as image_url parts; one text part as a plain string', async () => {
  const calls: { messages: unknown[] }[] = [];
  const fetchImpl = (async (_u: string, init: { body: string }) => { calls.push(JSON.parse(init.body)); return okJson('[]'); }) as unknown as typeof fetch;
  const msg: ModelMessage = { role: 'user', parts: [{ type: 'text', text: 'Transcribe this receipt.' }, { type: 'image', mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA' }, { type: 'image', mime: 'image/png', uri: 'https://img/x.png' }] };
  await generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [user('sys'), msg], output: { json: Schema } }, { fetchImpl });
  expect(calls[0].messages).toEqual([
    { role: 'user', content: 'sys' },
    { role: 'user', content: [{ type: 'text', text: 'Transcribe this receipt.' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } }, { type: 'image_url', image_url: { url: 'https://img/x.png' } }, { type: 'text', text: 'Return only JSON. No prose, no markdown fences.' }] },
  ]);
});

// Phase 8: a reply that calls tools returns them (content may be null); the tools ride on the request.
test('tools go out as functions; tool_calls come back neutral; tool calls and results go back in wire form', async () => {
  const calls: Record<string, unknown>[] = [];
  const fetchImpl = (async (_u: string, init: { body: string }) => {
    calls.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_goals', arguments: '{}' } }] } }] }) };
  }) as unknown as typeof fetch;
  const tools = [{ name: 'get_goals', description: 'd', parameters: { type: 'object' } }];
  const history: ModelMessage[] = [user('hi'), assistant('', [{ id: 'p1', name: 'check_purchase', arguments: { amount_cents: 100 } }]), toolResult('p1', 'check_purchase', '{"ok":true}')];
  const r = await generate(await db(), { task: 'categorise', promptVersion: 'v', messages: history, output: 'text', tools }, { fetchImpl });
  expect(calls[0].tools).toEqual([{ type: 'function', function: { name: 'get_goals', description: 'd', parameters: { type: 'object' } } }]);
  expect(calls[0].response_format).toBeUndefined();
  expect(calls[0].messages).toEqual([
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'p1', type: 'function', function: { name: 'check_purchase', arguments: '{"amount_cents":100}' } }] },
    { role: 'tool', tool_call_id: 'p1', content: '{"ok":true}' },
  ]);
  expect(r.toolCalls).toEqual([{ id: 'c1', name: 'get_goals', arguments: '{}' }]);
  expect(r.text).toBe('');
});

test('listModels reads data[].id with the bearer key; 401 is auth; a 200 page that is not JSON is unreachable', async () => {
  const seen: { url: string; auth: string }[] = [];
  const ok = (async (url: string, init: { headers: Record<string, string> }) => { seen.push({ url, auth: init.headers.authorization }); return { ok: true, status: 200, json: async () => ({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }) }; }) as unknown as typeof fetch;
  expect(await listModels('deepseek', 'https://api.deepseek.com/v1/', 'sk-1', ok)).toEqual(['deepseek-chat', 'deepseek-reasoner']);
  expect(seen[0]).toEqual({ url: 'https://api.deepseek.com/v1/models', auth: 'Bearer sk-1' });
  const denied = (async () => ({ ok: false, status: 401 })) as unknown as typeof fetch;
  await expect(listModels('deepseek', 'https://x', 'bad', denied)).rejects.toMatchObject({ code: 'auth' });
  const portal = (async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } })) as unknown as typeof fetch;
  await expect(listModels('custom', 'https://x', 'sk', portal)).rejects.toMatchObject({ code: 'network' });
});

test('S-63: no redirect is followed, for any task or for the list of models: it could carry the texts and the key to another host', async () => {
  const seen: unknown[] = [];
  const f = (async (_u: string, init: RequestInit) => { seen.push(init.redirect); return { ...okJson('x'), json: async () => ({ choices: [{ message: { content: 'x' } }], data: [] }) }; }) as unknown as typeof fetch;
  await generate(await db(), { task: 'categorise', promptVersion: 'v', messages: [user('hi')], output: 'text' }, { fetchImpl: f });
  await listModels('custom', 'https://x/v1', 'k', f);
  expect(seen).toEqual(['error', 'error']);
});
