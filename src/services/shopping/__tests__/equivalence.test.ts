import { makeTestDb } from '@/data/__tests__/testDb';
import { bandsFor } from '@/integrations/classifier';
import { failingClassifierFetch, fakeClassifierFetch } from '@/integrations/classifier/testing';
import { classifierFetch, type Sent } from '@/test-utils/classifierFetch';
import type { Quote } from '@/engine/priceTypes';
import { judgeEquivalence, readVerdicts, type Wanted } from '../equivalence';
import { pruneVerdicts, verdictsFor } from '@/data/repos/shopping';
import { MAX_EQUIVALENCE_PAIRS, PRODUCT_EQUIVALENCE_TASK } from '../shoppingQuestions';

let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? mockKey : null)) }));
beforeEach(() => { mockKey = 'ts-key'; });

const quote = (title: string, sizeNorm: number | null = 1, unit: Quote['unit'] = 'l'): Quote => ({ store: 'ah', title, sizeNorm, unit, priceCents: 129, unitPriceCents: null, kind: 'app', sourceId: 'x', fetchedAt: '2026-10-04T00:00:00Z', url: 'https://x/secret' });
const milk: Wanted = { name: 'Halfvolle melk', unit: 'l', sizeNorm: 1 };
const wanted1 = new Map([[1, milk]]);
const found1 = new Map([[1, [quote('AH Halfvolle melk')]]]);
const db = () => makeTestDb().db;

test('bands at 0.49 / 0.50 / 0.89 / 0.90 use the config thresholds (act 0.90, calibrated on e1), not literals', async () => {
  expect(bandsFor(PRODUCT_EQUIVALENCE_TASK)).toEqual({ act: 0.9, ask: 0.5 });
  for (const [yes, verdict] of [[0.49, 'drop'], [0.5, 'alternative'], [0.89, 'alternative'], [0.9, 'use']] as const) {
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

// Clarity C11: a receipt line was found by the list's own product or name, so it is that product. Its text stays on the phone.
test('a receipt line is never asked about and gets no verdict of its own; only its size decides, within 2 %', async () => {
  const line = (title: string, sizeNorm: number | null, unit: Quote['unit'] = sizeNorm == null ? null : 'l'): Quote => ({ ...quote(title, sizeNorm, unit), store: 'lidl', kind: 'receipt', sourceId: 'receipts' });
  const lines = [line('HUISMERK HV MELK', 1), line('HUISMERK HV MELK ACTIE', 1.015), line('HUISMERK HV MELK GROOT', 1.025), line('HUISMERK HV MELK KILO', 1, 'kg'), line('HUISMERK HV MELK LOS', null)];
  const f = new Map([[1, [...lines, quote('AH Halfvolle melk')]]]);
  const d = db();
  const sent: Sent[] = [];
  const own = ['use', 'use', 'alternative', 'alternative', 'alternative'];
  expect((await judgeEquivalence(d, wanted1, f, { fetch: classifierFetch(() => ({ yes: 0.9 }), sent) })).get(1)!.map((j) => j.verdict)).toEqual([...own, 'use']);
  expect(sent.map((s) => Object.keys(s.questions).length)).toEqual([1]);
  expect(JSON.stringify(sent)).not.toContain('HUISMERK');
  expect((await verdictsFor(d, ['halfvolle melk'])).map((v) => v.titleNorm)).toEqual(['ah halfvolle melk']);
  expect((await readVerdicts(d, wanted1, f)).get(1)!.map((j) => j.verdict)).toEqual([...own, 'use']);
  mockKey = null;
  expect((await judgeEquivalence(db(), wanted1, f)).get(1)!.map((j) => j.verdict)).toEqual([...own, 'drop']);
  // No usual size is known: whatever was bought is it.
  const any = new Map([[1, { ...milk, sizeNorm: null }]]);
  expect((await readVerdicts(db(), any, new Map([[1, lines]]))).get(1)!.map((j) => j.verdict)).toEqual(Array(5).fill('use'));
});

// The review of steps 1 to 3 (S-5): nameNorm drops the size, so "Cola 1,5 L" finds "COLA 0,5L" too.
test('no usual size: the size in the words on the list decides about a receipt line; words without one take what was bought', async () => {
  const line = (title: string, sizeNorm: number | null): Quote => ({ ...quote(title, sizeNorm, sizeNorm == null ? null : 'l'), store: 'lidl', kind: 'receipt', sourceId: 'receipts' });
  const lines = new Map([[1, [line('COLA 0,5L', 0.5), line('COLA 1,5L', 1.5), line('COLA', null)]]]);
  const verdicts = async (name: string) => (await readVerdicts(db(), new Map([[1, { name, unit: null, sizeNorm: null }]]), lines)).get(1)!.map((j) => j.verdict);
  expect(await verdicts('Cola 1,5 L')).toEqual(['alternative', 'use', 'alternative']);
  expect(await verdicts('Cola 500 ml')).toEqual(['use', 'alternative', 'alternative']);
  expect(await verdicts('Cola')).toEqual(['use', 'use', 'use']);
});

// Clarity C11 (S-22): a first check judges about a third of what it finds. A product that was not judged is told apart from one that is another product.
test('readVerdicts marks what nobody judged yet, and nothing else', async () => {
  const d = db();
  await judgeEquivalence(d, wanted1, new Map([[1, [quote('AH Halfvolle melk')]]]), { fetch: classifierFetch(() => ({ yes: 0.6 }), []) });
  const line: Quote = { ...quote('HV MELK', 2), store: 'lidl', kind: 'receipt', sourceId: 'receipts' };
  const read = await readVerdicts(d, wanted1, new Map([[1, [quote('AH Halfvolle melk'), quote('Zaanse melk'), quote('Halfvolle melk'), line]]]));
  expect(read.get(1)!.map((j) => [j.verdict, j.unjudged ?? false])).toEqual([['alternative', false], ['alternative', true], ['use', false], ['alternative', false]]);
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

// Clarity C11: the 120 questions went to the first few products of the list, and the rest had no counted price after a check.
test('12 products in 3 shops with 10 quotes per source: after one check every product has a counted price at every shop and source', async () => {
  const sources = [['ah', 'ah'], ['lidl', 'lidl'], ['jumbo', 'jumbo'], ['jumbo', 'checkjebon']];
  const ids = Array.from({ length: 12 }, (_, i) => i + 1);
  const wanted = new Map<number, Wanted>(ids.map((id) => [id, { name: `Product ${id}`, unit: 'l', sizeNorm: 1 }]));
  const found = new Map<number, Quote[]>(ids.map((id) => [id, sources.flatMap(([store, sourceId]) => Array.from({ length: 10 }, (_, n) => ({ ...quote(`Found ${id} number ${n}`), store, sourceId })))]));
  const sent: Sent[] = [];
  const r = await judgeEquivalence(db(), wanted, found, { fetch: classifierFetch(() => ({ yes: 0.9 }), sent) });
  expect(sent.reduce((n, s) => n + Object.keys(s.questions).length, 0)).toBe(MAX_EQUIVALENCE_PAIRS); // the same number of questions
  for (const id of ids) {
    const counted = sources.filter(([store, sourceId]) => r.get(id)!.some((j) => j.verdict === 'use' && j.quote.store === store && j.quote.sourceId === sourceId));
    expect([id, counted]).toEqual([id, sources]);
  }
  // The shops' own order decides which quote goes first: the first of each source is asked, not any.
  expect(ids.every((id) => r.get(id)![0].verdict === 'use' && r.get(id)![9].verdict === 'drop')).toBe(true);
});

// Clarity C11 (S-36): questions about what is dearer than a product already judged right, or of a size that is not compared, change nothing. Nor
// (S-43) do those about another size than the owner's own, where the shop has that one; a list that asks for litres can use packs of any size (S-50).
test.each([['packs', {}, 65, /^(cheaper|offer|lidl)/], ['litres', { byQuantity: 'l' as const }, MAX_EQUIVALENCE_PAIRS, /^(cheaper|offer|lidl|half|bigger)/]] as const)('the questions that can change something are asked first: an item in %s', async (_what, counted, can, those) => {
  const d = db();
  const right = quote('AH Halfvolle melk');
  await judgeEquivalence(d, wanted1, new Map([[1, [right]]]), { fetch: classifierFetch(() => ({ yes: 0.95 }), []) });
  const some = (n: number, title: string, over: Partial<Quote> = {}) => Array.from({ length: n }, (_, i) => ({ ...quote(`${title} ${i}`), ...over }));
  const offer: Quote['offer'] = { kind: 'percent', percent: 50, validFrom: null, validUntil: null, text: '50% korting' };
  const found = new Map([[1, [right, ...some(60, 'dearer', { priceCents: 149 }), ...some(60, 'bigger', { sizeNorm: 3 }), ...some(30, 'in pieces', { unit: 'pc', sizeNorm: 6 }),
    ...some(15, 'half', { sizeNorm: 0.5, priceCents: 200 }), ...some(30, 'cheaper', { priceCents: 119 }), ...some(20, 'offer', { priceCents: 149, offer }), ...some(15, 'lidl', { store: 'lidl', sourceId: 'lidl', priceCents: 300 })]]]);
  const sent: Sent[] = [];
  await judgeEquivalence(d, new Map([[1, { ...milk, ...counted }]]), found, { fetch: classifierFetch(() => ({ yes: 0.1 }), sent) });
  const asked = sent.flatMap((s) => Object.values(s.state as Record<string, { found: { title: string } }>).map((x) => x.found.title));
  expect(asked).toHaveLength(MAX_EQUIVALENCE_PAIRS); // as many as before
  expect(asked.slice(0, can).filter((x) => !those.test(x))).toEqual([]); // though the cheaper ones came last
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

test('a judged pair is kept: the second check asks nothing, a restart reads it back, and verdicts older than a month are pruned', async () => {
  const d = db();
  const f = new Map([[1, [quote('Halfvolle melk'), quote('AH Halfvolle melk'), quote('AH Volle melk')]]]);
  const sent: Sent[] = [];
  const first = await judgeEquivalence(d, wanted1, f, { fetch: classifierFetch((id, _q, state) => ({ yes: JSON.stringify(state[id]).includes('Volle') ? 0.1 : 0.9 }), sent) });
  expect(first.get(1)!.map((j) => j.verdict)).toEqual(['use', 'use', 'drop']);
  expect(await verdictsFor(d, ['halfvolle melk'])).toHaveLength(2);
  const again: Sent[] = [];
  const second = await judgeEquivalence(d, wanted1, f, { fetch: classifierFetch(() => ({ yes: 0.5 }), again) });
  expect(again).toHaveLength(0); // nothing new to ask
  expect(second.get(1)!.map((j) => j.verdict)).toEqual(['use', 'use', 'drop']);
  // "after a restart": no classifier involved at all
  mockKey = null;
  expect((await readVerdicts(d, wanted1, f)).get(1)!.map((j) => j.verdict)).toEqual(['use', 'use', 'drop']);
  // a pair never judged is an alternative, not a price
  const other = new Map([[1, [quote('Biologische melk')]]]);
  expect((await readVerdicts(d, wanted1, other)).get(1)![0].verdict).toBe('alternative');
  await pruneVerdicts(d, '2999-01-01T00:00:00Z');
  expect(await verdictsFor(d, ['halfvolle melk'])).toHaveLength(0);
});
