import { z } from 'zod';
import { complete, LlmError } from '../openaiCompatible';
import { makeTestDb } from '@/data/__tests__/testDb';
import { setTaskConfig } from '../settings';
jest.mock('../secrets', () => ({ getApiKey: async () => 'sk-test' }));
const okJson = (content: string) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) });
const Schema = z.array(z.object({ merchant_key: z.string(), category: z.string(), confidence: z.number() }));

async function db() { const d = makeTestDb().db; await setTaskConfig(d, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' }); return d; }

test('sends temperature 0 and json instruction, validates with zod', async () => {
  const calls: any[] = [];
  const fetchImpl = (async (url: string, init: any) => { calls.push({ url, body: JSON.parse(init.body) }); return okJson('[{"merchant_key":"name:X","category":"Groceries","confidence":0.9}]'); }) as any;
  const r = await complete(await db(), 'categorise', [{ role: 'user', content: 'hi' }], { json: true, schema: Schema, promptVersion: 'categorise@v1', fetchImpl });
  expect(calls[0].url).toBe('https://x/v1/chat/completions'); expect(calls[0].body.temperature).toBe(0); expect(calls[0].body.model).toBe('m');
  expect(r.data[0].category).toBe('Groceries'); expect(r.retried).toBe(false);
});
test('retries once with the validator error, then succeeds', async () => {
  let n = 0;
  const fetchImpl = (async (_u: string, init: any) => { n++; if (n === 1) return okJson('{"nope":1}'); expect(JSON.parse(init.body).messages.at(-1).content).toMatch(/failed/); return okJson('[{"merchant_key":"k","category":"Groceries","confidence":1}]'); }) as any;
  const r = await complete(await db(), 'categorise', [{ role: 'user', content: 'hi' }], { json: true, schema: Schema, promptVersion: 'v', fetchImpl });
  expect(r.retried).toBe(true); expect(n).toBe(2);
});
test('second failure → LlmError schema', async () => {
  const fetchImpl = (async () => okJson('garbage')) as any;
  await expect(complete(await db(), 'categorise', [{ role: 'user', content: 'hi' }], { json: true, schema: Schema, promptVersion: 'v', fetchImpl })).rejects.toMatchObject({ code: 'invalid-json' });
});
test('401 → auth; no config → not-configured', async () => {
  const fetchImpl = (async () => ({ ok: false, status: 401, text: async () => 'bad key' })) as any;
  await expect(complete(await db(), 'categorise', [], { promptVersion: 'v', fetchImpl })).rejects.toMatchObject({ code: 'auth' });
  await expect(complete(makeTestDb().db, 'categorise', [], { promptVersion: 'v', fetchImpl })).rejects.toMatchObject({ code: 'not-configured' });
});
