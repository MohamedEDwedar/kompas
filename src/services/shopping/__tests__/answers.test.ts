import { makeTestDb } from '@/data/__tests__/testDb';
import { addItem, createList, getList, OWNER_VERDICT, pruneVerdicts, readListChecks, saveQuotes, saveVerdicts, standingCheck, updateItem, verdictsFor } from '@/data/repos/shopping';
import { loadOpenLists } from '@/hooks/useLists';
import { itemNorm } from '@/normalise/item';
import { classifierFetch, type Sent } from '@/test-utils/classifierFetch';
import { fakeQuote } from '@/integrations/prices/testing';
import { answerProduct, withdrawAnswer } from '../answers';
import { judgeEquivalence, readVerdicts, type Wanted } from '../equivalence';
import { refreshListBest } from '../listBest';
import { cachedListQuotes, listPriceModel } from '../prices';
import { EQUIVALENCE_VERSION } from '../shoppingQuestions';

// Clarity C11 (S-52): the owner says of a product that is perhaps the one "This is it" or "Not this". That holds for the product from then on,
// on every list and in every later check; the classifier is not asked about it again and cannot change it.
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? 'ts-key' : null)) }));

let mockAfter: (() => Promise<unknown>) | null = null; // what happens just after a list was seen to be as it was checked
jest.mock('@/data/repos/shopping', () => {
  const actual = jest.requireActual('@/data/repos/shopping');
  return { ...actual, standingCheck: async (...a: unknown[]) => { const r = await actual.standingCheck(...a), then = mockAfter; mockAfter = null; await then?.(); return r; } };
});

const NOW = new Date('2026-10-05T10:00:00Z');
const PIECE = { sizeNorm: 1, unit: 'pc' as const };
const judged = (text: string, store: string, title: string, verdict: 'use' | 'alternative' | 'drop', yes: number) =>
  ({ wantedNorm: itemNorm(text), store, titleNorm: itemNorm(title), ...PIECE, verdict, yes, promptVersion: EQUIVALENCE_VERSION, judgedAt: NOW.toISOString() });
const PAK = 'Halfvolle melk pak', MAGERE = 'Magere melk';
/** Milk and bread. Lidl has bread, a milk the classifier called "perhaps", and one that nobody judged. */
async function shopped(lists = 1) {
  const { db } = makeTestDb();
  const ids: number[] = [], milk: number[] = [];
  for (let n = 0; n < lists; n++) {
    const id = await createList(db, { name: `L${n}`, rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: ['ah', 'lidl'] }, NOW);
    ids.push(id);
    milk.push(await addItem(db, { listId: id, text: 'Melk', productId: null, origin: 'typed' }, NOW));
    await addItem(db, { listId: id, text: 'Brood', productId: null, origin: 'typed' }, NOW);
  }
  await saveVerdicts(db, [judged('Melk', 'ah', 'melk', 'use', 0.95), judged('Brood', 'ah', 'brood', 'use', 0.95), judged('Brood', 'lidl', 'brood', 'use', 0.95), judged('Melk', 'lidl', PAK, 'alternative', 0.7)]);
  const rows: [string, string, string, number][] = [['Melk', 'ah', 'melk', 100], ['Brood', 'ah', 'brood', 200], ['Brood', 'lidl', 'brood', 160], ['Melk', 'lidl', PAK, 60], ['Melk', 'lidl', MAGERE, 50]];
  const at = NOW.toISOString();
  await saveQuotes(db, rows.map(([text, storeKey, title, priceCents]) => ({ queryNorm: itemNorm(text), storeKey, sourceId: storeKey, kind: 'app' as const, title, ...PIECE, priceCents, unitPriceCents: null, offerJson: null, url: null, fetchedAt: at, cachedAt: at })));
  const read = async (n = 0) => { const m = (await listPriceModel(db, (await getList(db, ids[n]))!, NOW, async () => null)).model!; const it = m.items.get(milk[n])!; return { m, it, lines: it.lines.map((l) => [l.store, l.cents]), asks: it.asks.map((a) => a.quote.title) }; };
  const quoteOf = async (title: string) => (await read()).it.alternatives.find((q) => q.title === title)!;
  const kept = async (title: string) => (await verdictsFor(db, ['melk'])).find((r) => r.titleNorm === itemNorm(title));
  return { db, ids, milk, read, quoteOf, kept };
}

test('"This is it": the product counts from then on; "Not this": it is gone', async () => {
  const f = await shopped();
  expect(await f.read()).toMatchObject({ lines: [['ah', 100]], asks: [PAK, MAGERE] }); // what the classifier doubted first, then what nobody judged
  await answerProduct(f.db, 'Melk', await f.quoteOf(MAGERE), false, NOW);
  expect(await f.read()).toMatchObject({ lines: [['ah', 100]], asks: [PAK] });
  expect((await f.read()).it.alternatives.map((q) => q.title)).toEqual([PAK]);
  await answerProduct(f.db, 'Melk', await f.quoteOf(PAK), true, NOW);
  expect(await f.read()).toMatchObject({ lines: [['lidl', 60], ['ah', 100]], asks: [] });
});

test('Undo puts back what was there: the classifier\'s "perhaps" with its number, or nothing at all', async () => {
  const f = await shopped();
  const pak = await answerProduct(f.db, 'Melk', await f.quoteOf(PAK), true, NOW);
  await pak();
  expect(await f.kept(PAK)).toMatchObject({ verdict: 'alternative', yes: 0.7, promptVersion: EQUIVALENCE_VERSION });
  const magere = await answerProduct(f.db, 'Melk', await f.quoteOf(MAGERE), false, NOW);
  await magere();
  expect(await f.kept(MAGERE)).toBeUndefined();
  expect(await f.read()).toMatchObject({ lines: [['ah', 100]], asks: [PAK, MAGERE] });
});

test('no check asks about it again or changes it: not a later one, not one that was running, not another question; age does not remove it', async () => {
  const f = await shopped();
  await answerProduct(f.db, 'Melk', await f.quoteOf(PAK), false, NOW);
  const { wanted, found } = await cachedListQuotes(f.db, f.ids[0], NOW);
  const sent: Sent[] = [];
  await judgeEquivalence(f.db, wanted, new Map([...found].map(([id, qs]) => [id, [...qs]])), { fetch: classifierFetch(() => ({ yes: 0.99 }), sent) });
  expect(sent.length).toBeGreaterThan(0); // about the skimmed milk
  expect(JSON.stringify(sent)).not.toContain(PAK);
  await saveVerdicts(f.db, [judged('Melk', 'lidl', PAK, 'use', 0.99)]); // the answer to a question that was on its way when the owner tapped
  expect(await f.kept(PAK)).toMatchObject({ verdict: 'drop', yes: null, promptVersion: OWNER_VERDICT });
  await pruneVerdicts(f.db, '2999-01-01T00:00:00Z');
  expect((await verdictsFor(f.db, ['melk', 'brood'])).map((r) => r.titleNorm)).toEqual([itemNorm(PAK)]);
  expect((await f.read()).it.alternatives.map((q) => q.title)).not.toContain(PAK);
});

test('the owner can say otherwise later', async () => {
  const f = await shopped();
  const q = await f.quoteOf(PAK);
  await answerProduct(f.db, 'Melk', q, false, NOW);
  await answerProduct(f.db, 'Melk', q, true, NOW);
  expect(await f.kept(PAK)).toMatchObject({ verdict: 'use', promptVersion: OWNER_VERDICT });
});

test('what the last check came to is worked out again for every list, the Shopping page included, and Undo takes that back', async () => {
  const f = await shopped(3);
  await refreshListBest(f.db, f.ids[0], NOW);
  await refreshListBest(f.db, f.ids[1], NOW);
  await updateItem(f.db, f.milk[1], { qty: 2 }, NOW); // changed since its check; the third was never checked
  const shown = async () => (await loadOpenLists(f.db, NOW)).map((l) => [l.name, l.best && [l.best.store, l.best.cents]]);
  expect(await shown()).toEqual([['L0', null], ['L1', null], ['L2', null]]); // Lidl perhaps has everything, for less
  const old = (await readListChecks(f.db, f.ids)).get(f.ids[1]);
  const undo = await answerProduct(f.db, 'Melk', await f.quoteOf(PAK), true, NOW);
  expect(await shown()).toEqual([['L0', ['lidl', 220]], ['L1', null], ['L2', null]]);
  expect((await f.read()).m.totals.map((t) => [t.store, t.best])).toEqual([['lidl', true], ['ah', false]]);
  const checks = await readListChecks(f.db, f.ids);
  expect([checks.get(f.ids[1]), checks.has(f.ids[2])]).toEqual([old, false]);
  await undo();
  expect(await shown()).toEqual([['L0', null], ['L1', null], ['L2', null]]);
});

test('what the owner answered about stays on the item, apart from the other products found, and "Change" makes it a question again (S-63)', async () => {
  const f = await shopped();
  await refreshListBest(f.db, f.ids[0], NOW);
  const pak = await f.quoteOf(PAK), said = async () => (await f.read()).it.answered.map((a) => [a.quote.title, a.cents, a.yes]);
  expect(await said()).toEqual([]);
  await answerProduct(f.db, 'Melk', await f.quoteOf(MAGERE), false, NOW);
  await answerProduct(f.db, 'Melk', pak, true, NOW);
  expect([await said(), (await f.read()).it.alternatives]).toEqual([[[MAGERE, 50, false], [PAK, 60, true]], []]);
  const best = async () => (await readListChecks(f.db, f.ids)).get(f.ids[0])!.best?.store ?? null;
  expect(await best()).toBe('lidl');
  await withdrawAnswer(f.db, 'Melk', pak, NOW);
  expect(await f.read()).toMatchObject({ lines: [['ah', 100]], asks: [PAK] });
  expect([await said(), await f.kept(PAK), await best()]).toEqual([[[MAGERE, 50, false]], undefined, null]);
});

test('an answer goes before the rule for the same name and size, for what the shop sells now; what was bought is no question (review, Minor 2)', async () => {
  const { db } = makeTestDb();
  const wanted = new Map<number, Wanted>([[1, { name: 'Kaas', unit: 'kg', sizeNorm: 0.5 }]]), sold = fakeQuote('ah', 'kaas', { sizeNorm: 0.5, unit: 'kg' });
  const found = () => new Map([[1, [sold, { ...sold, kind: 'receipt' as const, sourceId: 'receipts' }]]]);
  const verdicts = async () => [await readVerdicts(db, wanted, found()), await judgeEquivalence(db, wanted, found())].map((m) => m.get(1)!.map((j) => j.verdict));
  expect(await verdicts()).toEqual([['use', 'use'], ['use', 'use']]);
  await answerProduct(db, 'Kaas', sold, false, NOW);
  expect(await verdicts()).toEqual([['drop', 'use'], ['drop', 'use']]);
});

test('a list that is changed while an answer is worked out does not get the outcome as if it had been checked so (review, Minor 3)', async () => {
  const f = await shopped();
  await refreshListBest(f.db, f.ids[0], NOW);
  const pak = await f.quoteOf(PAK);
  mockAfter = () => updateItem(f.db, f.milk[0], { qty: 2 }, NOW);
  await answerProduct(f.db, 'Melk', pak, true, NOW);
  expect((await standingCheck(f.db, (await getList(f.db, f.ids[0]))!, NOW))!.status).toBe('changed');
  expect((await loadOpenLists(f.db, NOW))[0].best).toBeNull();
});
