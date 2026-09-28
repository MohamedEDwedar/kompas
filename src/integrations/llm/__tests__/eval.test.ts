import { textOf } from '@/integrations/model';
import { makeTestDb } from '@/data/__tests__/testDb';
import { merchantRules, llmCalls } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { runEval, scoreCategorise } from '../eval';
import fixture from '../../../../tests/fixtures/llm/categorise/merchants.json';
jest.mock('../secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key: the model classifies (Task 4b)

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

// Phase 4 Task 11: the receipt and item evals (tools/llm-eval.ts --task receipt|items).
import itemsEval from '../../../../tests/fixtures/llm/items-eval.json';
import { scoreItems, scoreReceipt, itemEvalMessages } from '../evalScore';
import { ReceiptSchema } from '@/integrations/receipts/schema';
import synthetic from '../../../../tests/fixtures/receipts/01-synthetic/llm-response.json';
import syntheticExpected from '../../../../tests/fixtures/receipts/01-synthetic/expected.json';

test('scoreItems: subcategory must match; the product exactly or within two edits; null stays null', () => {
  const answer = itemsEval.map((f) => ({ name_norm: '', product_canonical: f.expected.product, subcategory: f.expected.subcategory, confidence: 0.9 }));
  answer[1] = { ...answer[1], product_canonical: 'bananen' }; // two edits from banaan: still right
  answer[3] = { ...answer[3], subcategory: 'Alcohol' };
  answer[9] = { ...answer[9], product_canonical: 'statiegeld' };
  const s = scoreItems(answer, itemsEval);
  expect(s.correct).toBe(8);
  expect(s.wrong.map((w) => w.name)).toEqual(['COLA ZERO 1,5L', 'STATIEGELD']);
});

test('the item eval sends the real prompt with the names keyed by their normalised name', () => {
  const [system, user] = itemEvalMessages(itemsEval);
  expect(textOf(system)).toMatch(/^You map Dutch receipt item names/);
  const body = JSON.parse(textOf(user));
  expect(body.items[0]).toEqual({ name_norm: 'biologisch halfvolle melk', name: 'BIO HV MELK 1L', price_cents: 159 });
  expect(body.SUBCATEGORIES).toContain('Statiegeld & korting');
});

test('scoreReceipt: total, item count ±1, status and whether it could link on its own', () => {
  const parsed = ReceiptSchema.parse(synthetic);
  const now = new Date('2026-09-13T12:00:00+02:00');
  expect(scoreReceipt(parsed, syntheticExpected, now)).toEqual({ totalOk: true, countOk: true, status: 'parsed', autoLinkable: true });
  expect(scoreReceipt({ ...parsed, total_cents: 999 }, syntheticExpected, now)).toMatchObject({ totalOk: false, autoLinkable: false });
  expect(scoreReceipt({ ...parsed, purchased_at: null }, syntheticExpected, now)).toMatchObject({ totalOk: true, autoLinkable: false });
});
