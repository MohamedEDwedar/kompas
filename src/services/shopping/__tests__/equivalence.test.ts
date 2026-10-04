import { makeTestDb } from '@/data/__tests__/testDb';
import { bandsFor } from '@/integrations/classifier';
import { failingClassifierFetch, fakeClassifierFetch } from '@/integrations/classifier/testing';
import { classifierFetch, type Sent } from '@/test-utils/classifierFetch';
import type { Quote } from '@/engine/priceTypes';
import { judgeEquivalence, type Wanted } from '../equivalence';
import { MAX_EQUIVALENCE_PAIRS, PRODUCT_EQUIVALENCE_TASK } from '../shoppingQuestions';

let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? mockKey : null)) }));
beforeEach(() => { mockKey = 'ts-key'; });

const quote = (title: string, sizeNorm: number | null = 1, unit: Quote['unit'] = 'l'): Quote => ({ store: 'ah', title, sizeNorm, unit, priceCents: 129, unitPriceCents: null, kind: 'app', sourceId: 'x', fetchedAt: '2026-10-04T00:00:00Z', url: 'https://x/secret' });
const milk: Wanted = { name: 'Halfvolle melk', unit: 'l', sizeNorm: 1 };
const wanted1 = new Map([[1, milk]]);
const found1 = new Map([[1, [quote('AH Halfvolle melk')]]]);
const db = () => makeTestDb().db;

test('bands at 0.49 / 0.50 / 0.79 / 0.80 use the config thresholds, not literals', async () => {
  expect(bandsFor(PRODUCT_EQUIVALENCE_TASK)).toEqual({ act: 0.8, ask: 0.5 });
  for (const [yes, verdict] of [[0.49, 'drop'], [0.5, 'alternative'], [0.79, 'alternative'], [0.8, 'use']] as const) {
    const r = await judgeEquivalence(db(), wanted1, found1, { fetch: classifierFetch(() => ({ yes }), []) });
    expect(r.get(1)![0]).toMatchObject({ verdict, yes });
  }
});

test('the request holds names and sizes only, one question per differing pair, exact matches ask nothing', async () => {
  const sent: Sent[] = [];
  const f = new Map([[1, [quote('Halfvolle melk'), quote('AH Halfvolle melk')]]]);
  const r = await judgeEquivalence(db(), wanted1, f, { fetch: classifierFetch(() => ({ yes: 0.9 }), sent) });
  expect(Object.keys(sent[0].questions)).toHaveLength(1);
  expect(JSON.stringify(sent[0].state)).not.toMatch(/storeKey|priceCents|url|secret/);
  expect(r.get(1)!.map((j) => [j.verdict, j.yes])).toEqual([['use', null], ['use', 0.9]]);
});

test('1 l vs 1.5 l drops at yes 0.1', async () => {
  const f = new Map([[1, [quote('Halfvolle melk', 1.5)]]]);
  const r = await judgeEquivalence(db(), wanted1, f, { fetch: classifierFetch(() => ({ yes: 0.1 }), []) });
  expect(r.get(1)![0].verdict).toBe('drop');
});

test('no key: exact name and size only, nothing sent', async () => {
  mockKey = null;
  const sent: Sent[] = [];
  const f = new Map([[1, [quote('Halfvolle melk'), quote('AH Halfvolle melk'), quote('Halfvolle melk', 1.5)]]]);
  const r = await judgeEquivalence(db(), wanted1, f, { fetch: classifierFetch(() => ({ yes: 0.9 }), sent) });
  expect(sent).toHaveLength(0);
  expect(r.get(1)!.map((j) => j.verdict)).toEqual(['use', 'drop', 'drop']);
});

test('more than 120 pairs: the surplus falls back to the rule', async () => {
  const f = new Map([[1, Array.from({ length: MAX_EQUIVALENCE_PAIRS + 5 }, (_, i) => quote(`Melk ${i}`))]]);
  const sent: Sent[] = [];
  const r = await judgeEquivalence(db(), wanted1, f, { fetch: classifierFetch(() => ({ yes: 0.9 }), sent) });
  expect(sent.reduce((n, s) => n + Object.keys(s.questions).length, 0)).toBe(MAX_EQUIVALENCE_PAIRS);
  const v = r.get(1)!.map((j) => j.verdict);
  expect(v.slice(0, MAX_EQUIVALENCE_PAIRS).every((x) => x === 'use')).toBe(true);
  expect(v.slice(MAX_EQUIVALENCE_PAIRS)).toEqual(Array(5).fill('drop'));
});

test('a batch over the provider batch budget is split into several requests', async () => {
  const long = 'x'.repeat(1000);
  const f = new Map([[1, Array.from({ length: MAX_EQUIVALENCE_PAIRS }, (_, i) => quote(`Melk ${i} ${long}`))]]);
  const sent: Sent[] = [];
  const r = await judgeEquivalence(db(), wanted1, f, { fetch: classifierFetch(() => ({ yes: 0.9 }), sent) });
  expect(sent.length).toBeGreaterThan(1); // packed within batchBudget (tighter than maxStateTokens)
  expect(r.get(1)!.every((j) => j.verdict === 'use')).toBe(true);
});

test('a rate-limited classifier falls back to the rule, no throw', async () => {
  const f = new Map([[1, [quote('Halfvolle melk'), quote('AH Halfvolle melk')]]]);
  const r = await judgeEquivalence(db(), wanted1, f, { fetch: failingClassifierFetch('rateLimited') });
  expect(r.get(1)!.map((j) => j.verdict)).toEqual(['use', 'drop']);
});

test('a provider that refuses big requests as too large: halved, every pair still answered; an oversized single keeps its rule verdict', async () => {
  const f = new Map([[1, Array.from({ length: 40 }, (_, i) => quote(`Melk ${i}`))]]);
  const fetchImpl = fakeClassifierFetch((req) => {
    const keys = Object.keys(req.questions);
    if (keys.length > 4 || JSON.stringify(req.state).includes('Melk 7"')) return { fail: 'tooLarge' };
    return Object.fromEntries(keys.map((k) => [k, { yes: 0.9 }]));
  });
  const r = await judgeEquivalence(db(), wanted1, f, { fetch: fetchImpl });
  const v = r.get(1)!.map((j) => j.verdict);
  expect(v.filter((x) => x === 'use')).toHaveLength(39);
  expect(v[7]).toBe('drop'); // skipped as too big alone: its rule verdict
});
