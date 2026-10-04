import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import { buildBatch, classifyBatched, estimateTokens, partialAnswers, questionTokens, type Batch, type BatchItem, type YesNoQuestion } from '@/integrations/classifier';
import { matchQuestion } from '@/services/stores/storeQuestions';
import { fakeClassifierFetch, type Respond } from '../testing';

// classifyBatched: every caller's items packed by buildBatch, and a provider refusal "too big" (the live 400
// max_tokens_exceeded) answered by halving the request down to one item, which is skipped when it still does not fit.

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async () => 'ts-key') }));
const mockWarn = jest.fn();
jest.mock('@/lib/log', () => ({ log: { warn: (...a: unknown[]) => mockWarn(...a), info: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

const side = (n: number) => ({ name: `Winkel ${n} B.V. Amsterdam`, sources: ['bank', 'receipt'], category: 'Boodschappen', sample: { date: '2026-09-12', amount: '-23,45' } });
const pairs = (n: number): (BatchItem<YesNoQuestion> & { id: string })[] =>
  Array.from({ length: n }, (_, i) => ({ id: `match_${i}`, state: { a: side(i), b: side(i + 1) }, questions: (p: string) => ({ [p]: matchQuestion(p) }) }));
const pathOf = (x: { id: string }) => x.id;

const cost = (b: { state: unknown; questions: Batch['questions'] }) => estimateTokens(b.state) + Object.values(b.questions).reduce((a, q) => a + questionTokens(q), 0);

/** A server that refuses (400 max_tokens_exceeded) any request over `cap` estimated tokens, and records those it took. */
function server(cap: number, big: (req: Parameters<Respond>[0]) => boolean = () => false) {
  const taken: string[][] = [];
  let refused = 0;
  const f = fakeClassifierFetch((req) => {
    if (cost(req) > cap || big(req)) { refused++; return { fail: 'tooLarge' }; }
    taken.push(Object.keys(req.questions));
    return {};
  });
  return { f, taken, refused: () => refused };
}
const task = { task: 'storeMatch', promptVersion: 'storeMatch@v1' };

describe('classifyBatched', () => {
  beforeEach(() => mockWarn.mockClear());

  test('200 store-match pairs: split in batches, every pair answered, nothing refused when the budget holds', async () => {
    const { db } = makeTestDb();
    const s = server(1e9);
    const a = await classifyBatched(db, task, pairs(200), pathOf, { fetch: s.f });
    expect(Object.keys(a)).toHaveLength(200);
    expect(s.taken.length).toBeGreaterThan(1); // 200 pairs ≈ 80k tokens: more than one request under the 24k budget
    expect(s.refused()).toBe(0);
  });

  test('a request the provider refuses is halved and each half sent, recursively; all 200 pairs are answered', async () => {
    const { db } = makeTestDb();
    const s = server(3000); // far under the batch budget: the budget alone is too generous, as live
    const a = await classifyBatched(db, task, pairs(200), pathOf, { fetch: s.f });
    expect(Object.keys(a)).toHaveLength(200);
    expect(s.refused()).toBeGreaterThan(0);
    expect(s.taken.flat().sort()).toEqual(Array.from({ length: 200 }, (_, i) => `match_${i}`).sort()); // each pair once
    expect(mockWarn).not.toHaveBeenCalled();
  });

  test('one item too big on its own is skipped and logged without its content; the rest are answered', async () => {
    const { db } = makeTestDb();
    const s = server(1e9, (req) => 'match_7' in req.state);
    const a = await classifyBatched(db, task, pairs(20), pathOf, { fetch: s.f });
    expect(Object.keys(a)).toHaveLength(19);
    expect(a.match_7).toBeUndefined();
    expect(mockWarn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockWarn.mock.calls)).not.toMatch(/Winkel|Amsterdam/);
  });

  test('another failure is thrown as classify() throws it, not split', async () => {
    const { db } = makeTestDb();
    const f = fakeClassifierFetch(() => ({ fail: 'unavailable' }));
    await expect(classifyBatched(db, task, pairs(5), pathOf, { fetch: f })).rejects.toThrow(/typesafe 500/);
    expect(await db.select().from(llmCalls)).toHaveLength(1);
  });

  test('batching counts every question, with the provider margin: 200 pairs are several requests, each within the budget', () => {
    const batches = buildBatch(pairs(200), pathOf);
    expect(batches.length).toBeGreaterThan(1);
    for (const b of batches) expect(cost(b)).toBeLessThanOrEqual(24_000);
  });

  test('at most 3 requests are in flight', async () => {
    const { db } = makeTestDb();
    let now = 0, peak = 0, calls = 0;
    const inner = fakeClassifierFetch(() => ({}));
    const f = (async (u: string, i: RequestInit) => { calls++; peak = Math.max(peak, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return inner(u, i); }) as unknown as typeof fetch;
    await classifyBatched(db, task, pairs(200), pathOf, { fetch: f });
    expect(calls).toBeGreaterThan(3);
    expect(peak).toBe(3);
  });

  test('a rate limit mid-run stops further sends and is thrown', async () => {
    const { db } = makeTestDb();
    let calls = 0;
    const f = fakeClassifierFetch(() => (++calls >= 2 ? { fail: 'rateLimited', retryAfterS: 0 } : {}));
    await expect(classifyBatched(db, task, pairs(1000), pathOf, { fetch: f, sleep: async () => undefined })).rejects.toThrow(/429/);
    expect(buildBatch(pairs(1000), pathOf).length).toBeGreaterThan(10);
    expect(calls).toBeLessThanOrEqual(8); // the 3 first in flight, their one retry each, at most a couple more
  });

  test('K6: a failure throws with the answers of the requests that succeeded', async () => {
    const { db } = makeTestDb();
    let calls = 0;
    const f = fakeClassifierFetch(() => (++calls > 2 ? { fail: 'rateLimited', retryAfterS: 0 } : {}));
    const err = await classifyBatched(db, task, pairs(1000), pathOf, { fetch: f, sleep: async () => undefined }).catch((e) => e);
    expect(String(err)).toMatch(/429/);
    expect(Object.keys(partialAnswers(err)).length).toBeGreaterThan(0);
    expect(partialAnswers(new Error('x'))).toEqual({});
  });
});
