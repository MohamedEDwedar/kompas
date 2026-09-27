import { makeTestDb } from '@/data/__tests__/testDb';
import { merchantRules, llmCalls } from '@/data/schema';
import { setTaskConfig } from '../settings';
import { runEval, scoreCategorise } from '../eval';
import fixture from '../../../../tests/fixtures/llm/categorise/merchants.json';
jest.mock('../secrets', () => ({ getApiKey: async () => 'sk' }));

test('scoreCategorise counts matches and lists the misses as got → expected', () => {
  const rows = fixture.map((f, i) => ({ merchant_key: f.merchant_key, display_name: f.expected.display_name, category: i < 2 ? 'Other' : f.expected.category, subcategory: null, confidence: 0.9 }));
  const s = scoreCategorise(rows, fixture);
  expect(s.correct).toBe(fixture.length - 2);
  expect(s.wrong[0]).toEqual({ name: fixture[0].expected.display_name, got: 'Other', expected: fixture[0].expected.category });
});

test('runEval sends the fixture through the categorise prompt, scores it and writes no rules', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'deepseek-chat' });
  const answer = fixture.map((f) => ({ merchant_key: f.merchant_key, display_name: f.expected.display_name, category: f.expected.category, subcategory: null, confidence: 0.9 }));
  const fetchImpl = (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 2000, completion_tokens: 600 } }) })) as unknown as typeof fetch;
  const r = await runEval(db, 'categorise', { fetchImpl });
  expect(r).toEqual(expect.objectContaining({ task: 'categorise', total: 20, correct: 20, wrong: [] }));
  expect(r.avgMs).toBeGreaterThanOrEqual(0);
  expect(await db.select().from(merchantRules)).toHaveLength(0);
  expect(await db.select().from(llmCalls)).toHaveLength(1);
});
