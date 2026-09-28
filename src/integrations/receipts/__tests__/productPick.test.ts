import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { findAlias, listProducts, subcategoryByName, upsertProduct } from '@/data/repos/products';
import { getSetting } from '@/data/repos/settings';
import { llmCalls, receiptItems, receipts } from '@/data/schema';
import { setTaskConfig } from '@/integrations/llm/settings';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { aiCallsPerTask } from '@/i18n/compose';
import { runEval, type EvalCase, type EvalSet, type RecordedResponse } from '@/integrations/classifier/eval/run';
import { nameNorm } from '@/normalise/item';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { fakeClassifierFetch } from '@/integrations/classifier/testing';
import { classifyItems, classifyPending } from '../classify';
import { MAX_PRODUCT_OPTIONS, NEW_PRODUCT, productQuestion } from '../productQuestions';
import h3 from '../../../../tests/fixtures/jev/h3-products.set.json';
import h3Answers from '../../../../tests/fixtures/jev/h3-products.answers.json';
import type { Db } from '@/data/db';

// H3 (Jev everywhere, spec §2): after Jev's subcategory, a Choice over the products already known in that
// subcategory (most-bought first, ≤ 254 plus `new`). ≥ 0.80 reuses the product; 0.50–0.80 reuses it and flags the
// line; below 0.50 or `new` the model names a new product. Without a key, today's model path (edit distance ≤ 2).
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : 'sk') }));
beforeEach(() => { mockKey = 'ts-key'; });

const MODEL = { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' };
const sub = (db: Db, name: string) => subcategoryByName(db, 'boodschappen', name).then((id) => id!);

async function lidl(names: string[], opts: { model?: boolean } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  if (opts.model) await setTaskConfig(db, 'default', MODEL);
  const melk = await upsertProduct(db, 'halfvolle melk', await sub(db, 'Zuivel & eieren'), 'l');
  const [r] = await db.insert(receipts).values({ source: 'photo', merchant: 'Lidl', purchasedAt: '2026-09-27', totalCents: 500, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
  const ids = await db.insert(receiptItems).values(names.map((name) => ({ receiptId: r.id, name, lineTotalCents: 129 }))).returning({ id: receiptItems.id });
  return { db, melk, items: names.map((name, i) => ({ receiptItemId: ids[i].id, name, store: 'Lidl', priceCents: 129 })) };
}

// Subcategory questions (`i<n>`, state = the printed name) and product questions (`p<n>`, state = { line, price }).
const SUBS: Record<string, string> = { 'BIO HV MELK': 'dairy_eggs', BANANEN: 'fruit', STATIEGELD: 'deposit_discount' };
const answer = (products: Record<string, { choice: string; confidence: number }>, subConfidence = 0.95): Pick => (id, _q, state) => {
  if (/^i\d+$/.test(id)) return SUBS[state[id]] ? { choice: SUBS[state[id]], confidence: subConfidence } : undefined;
  if (/^p\d+$/.test(id)) return products[state[id].line];
  return undefined;
};
const productRequests = (sent: any[]) => sent.filter((b) => Object.keys(b.questions).some((k) => k.startsWith('p')));
const modelSaw = (bodies: any[]) => bodies.map((b) => JSON.parse(b.messages[1].content.split('\n')[0]).items.map((i: any) => i.name));

describe('H3: reuse a known product', () => {
  test('Review Focus 3: "BIO HV MELK" on a Lidl receipt reuses the known "halfvolle melk"', async () => {
    const { db, melk, items } = await lidl(['BIO HV MELK', 'BANANEN'], { model: true });
    const sent: any[] = [];
    const modelBodies: any[] = [];
    const model = (body: any) => { modelBodies.push(body); return [{ name_norm: nameNorm('BANANEN'), product_canonical: 'banaan', subcategory: 'Fruit', confidence: 0.95 }]; };
    const r = await classifyItems(db, items, { fetchImpl: classifierFetch(answer({ 'BIO HV MELK': { choice: 'halfvolle melk', confidence: 0.9 } }), sent, model) });
    expect(r).toEqual({ classified: 2, needsReview: 0, llmCalls: 1 });
    const [milk, banana] = await db.select().from(receiptItems).orderBy(receiptItems.id);
    expect([milk.productId, milk.canonicalName, milk.subcategoryId, milk.kindSource, milk.needsReview]).toEqual([melk, 'halfvolle melk', await sub(db, 'Zuivel & eieren'), 'jev', 0]);
    expect(banana.canonicalName).toBe('banaan');
    expect((await listProducts(db)).map((p) => p.canonicalName).sort()).toEqual(['banaan', 'halfvolle melk']);
    // The model only names the line Jev did not place; no product question for Fruit (nothing known there yet).
    expect(modelSaw(modelBodies)).toEqual([['BANANEN']]);
    const [req] = productRequests(sent);
    expect(req.state).toEqual({ store: 'Lidl', lines: ['BIO HV MELK', 'BANANEN'], p0: { line: 'BIO HV MELK', price: 1.29 } });
    expect(Object.keys(req.questions)).toEqual(['p0']);
    expect(Object.keys(req.questions.p0.options)).toEqual(['halfvolle melk', NEW_PRODUCT]);
    // A sure reuse is remembered: the next receipt maps the line without Jev.
    expect(await findAlias(db, nameNorm('BIO HV MELK'))).toMatchObject({ productId: melk, source: 'llm' });
  });

  test.each([
    [0.8, true, 0],
    [0.79, true, 1],
    [0.5, true, 1],
    [0.49, false, 0],
  ] as const)('band edge %s: reused %s, review %s (no model set up)', async (confidence, reused, review) => {
    const { db, melk, items } = await lidl(['BIO HV MELK']);
    const r = await classifyItems(db, items, { fetchImpl: classifierFetch(answer({ 'BIO HV MELK': { choice: 'halfvolle melk', confidence } }), []) });
    const [row] = await db.select().from(receiptItems);
    expect([row.productId, row.needsReview, row.subcategoryId]).toEqual([reused ? melk : null, review, await sub(db, 'Zuivel & eieren')]);
    expect(r).toEqual({ classified: 1, needsReview: review, llmCalls: 0 });
    // Only a sure answer makes an alias; the flagged line asks again next time unless the owner corrects it.
    expect(await findAlias(db, nameNorm('BIO HV MELK'))).toEqual(confidence >= 0.8 ? expect.objectContaining({ productId: melk }) : null);
  });

  test('a line flagged by its subcategory stays flagged once, whatever the product answer', async () => {
    const { db, melk, items } = await lidl(['BIO HV MELK']);
    const r = await classifyItems(db, items, { fetchImpl: classifierFetch(answer({ 'BIO HV MELK': { choice: 'halfvolle melk', confidence: 0.6 } }, 0.6), []) });
    expect(r).toEqual({ classified: 1, needsReview: 1, llmCalls: 0 });
    expect((await db.select().from(receiptItems))[0]).toMatchObject({ productId: melk, needsReview: 1 });
  });

  test('`new` goes to the model, whose name is kept as it is: no edit-distance merge', async () => {
    const { db, melk, items } = await lidl(['BIO HV MELK'], { model: true });
    const model = () => [{ name_norm: nameNorm('BIO HV MELK'), product_canonical: 'halfvole melk', subcategory: 'Zuivel & eieren', confidence: 0.9 }];
    await classifyItems(db, items, { fetchImpl: classifierFetch(answer({ 'BIO HV MELK': { choice: NEW_PRODUCT, confidence: 0.92 } }), [], model) });
    const [row] = await db.select().from(receiptItems);
    expect(row.productId).not.toBe(melk);
    expect(row.canonicalName).toBe('halfvole melk');
  });

  test('with more than 255 known products, the 254 most-bought are offered, then `new`', async () => {
    const { db, items } = await lidl(['BIO HV MELK']);
    const dairy = await sub(db, 'Zuivel & eieren');
    const ids: number[] = [];
    for (let i = 0; i < 300; i++) ids.push(await upsertProduct(db, `zuivel ${String(i).padStart(3, '0')}`, dairy, null));
    const [old] = await db.insert(receipts).values({ source: 'photo', merchant: 'Lidl', purchasedAt: '2026-08-01', totalCents: 1, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
    // 254 products bought once, "zuivel 299" three times; "zuivel 000"–"045" and halfvolle melk never.
    const bought = ids.slice(46).flatMap((id, i) => (i === ids.length - 47 ? [id, id, id] : [id]));
    await db.insert(receiptItems).values(bought.map((productId) => ({ receiptId: old.id, name: 'x', lineTotalCents: 1, productId })));
    const sent: any[] = [];
    await classifyItems(db, items, { fetchImpl: classifierFetch(answer({}), sent) });
    const options = Object.keys(productRequests(sent)[0].questions.p0.options);
    expect(options).toHaveLength(MAX_PRODUCT_OPTIONS);
    expect(options[0]).toBe('zuivel 299');
    expect(options[options.length - 1]).toBe(NEW_PRODUCT);
    expect(options).not.toContain('zuivel 045');
    expect(options).not.toContain('halfvolle melk');
  });

  test('no product question for a deposit line or a subcategory with nothing known', async () => {
    const { db, items } = await lidl(['STATIEGELD', 'BANANEN']);
    const sent: any[] = [];
    await classifyItems(db, items, { fetchImpl: classifierFetch(answer({}), sent) });
    expect(sent).toHaveLength(1);
    expect(productRequests(sent)).toEqual([]);
  });
});

describe('H3: one receipt per request', () => {
  test('classifyPending: two receipts from the same store never share `lines` (or a request)', async () => {
    const { db } = await lidl(['BIO HV MELK', 'BANANEN']);
    const [second] = await db.insert(receipts).values({ source: 'photo', merchant: 'Lidl', purchasedAt: '2026-09-28', totalCents: 300, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
    await db.insert(receiptItems).values([{ receiptId: second.id, name: 'BIO HV MELK 1L', lineTotalCents: 139 }, { receiptId: second.id, name: 'KARNEMELK', lineTotalCents: 99 }]);
    const sent: any[] = [];
    const pick: Pick = (id, _q, state) => (/^i\d+$/.test(id) ? { choice: 'dairy_eggs', confidence: 0.95 } : /^p\d+$/.test(id) ? { choice: 'new', confidence: 0.9 } : undefined);
    await classifyPending(db, { fetchImpl: classifierFetch(pick, sent) });
    const products = productRequests(sent);
    expect(products.map((b) => b.state.lines)).toEqual([['BIO HV MELK', 'BANANEN'], ['BIO HV MELK 1L', 'KARNEMELK']]);
    // The subcategory requests are per receipt as well.
    const subs = sent.filter((b) => !productRequests([b]).length).map((b) => Object.values(b.state).filter((v) => v !== 'Lidl'));
    expect(subs).toEqual([['BIO HV MELK', 'BANANEN'], ['BIO HV MELK 1L', 'KARNEMELK']]);
  });

  test('no key: classifyPending still sends one model request per store, as before', async () => {
    mockKey = null;
    const { db } = await lidl(['BIO HV MELK'], { model: true });
    const [second] = await db.insert(receipts).values({ source: 'photo', merchant: 'Lidl', purchasedAt: '2026-09-28', totalCents: 300, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
    await db.insert(receiptItems).values([{ receiptId: second.id, name: 'KARNEMELK', lineTotalCents: 99 }]);
    const bodies: any[] = [];
    await classifyPending(db, { fetchImpl: classifierFetch(() => undefined, [], (b) => { bodies.push(b); return []; }) });
    expect(modelSaw(bodies)).toEqual([['BIO HV MELK', 'KARNEMELK']]);
  });
});

describe('H3: without Jev, or when it fails', () => {
  const typo = () => [{ name_norm: nameNorm('BIO HV MELK'), product_canonical: 'halfvole melk', subcategory: 'Zuivel & eieren', confidence: 0.9 }];

  test('no key: today\'s model path, the near-duplicate merges by edit distance, nothing sent to Jev', async () => {
    mockKey = null;
    const { db, melk, items } = await lidl(['BIO HV MELK'], { model: true });
    const sent: any[] = [];
    expect(await classifyItems(db, items, { fetchImpl: classifierFetch(() => undefined, sent, typo) })).toEqual({ classified: 1, needsReview: 0, llmCalls: 1 });
    expect(sent).toEqual([]);
    const [row] = await db.select().from(receiptItems);
    expect([row.productId, row.canonicalName, row.kindSource]).toEqual([melk, 'halfvolle melk', 'llm']);
    expect(await db.select().from(llmCalls).then((c) => c.map((x) => x.task))).toEqual(['itemKinds']);
  });

  test.each(['network', 503, 401] as const)('the product call fails (%s): the model names the product as before (edit distance kept)', async (failure) => {
    const { db, melk, items } = await lidl(['BIO HV MELK'], { model: true });
    const pick = answer({ 'BIO HV MELK': { choice: 'halfvolle melk', confidence: 0.9 } });
    const outcome = failure === 'network' ? 'network' : failure === 401 ? 'auth' : 'unavailable';
    // The subcategory call answers; the product call (questions `p<n>`) fails.
    const f = fakeClassifierFetch(
      (req) => (Object.keys(req.questions).some((k) => k.startsWith('p')) ? { fail: outcome } : Object.fromEntries(Object.entries(req.questions).map(([id, q]) => [id, pick(id, q, req.state)]))),
      classifierFetch(() => undefined, [], typo),
    );
    await classifyItems(db, items, { fetchImpl: f });
    const [row] = await db.select().from(receiptItems);
    expect([row.productId, row.canonicalName, row.kindSource, row.subcategoryId]).toEqual([melk, 'halfvolle melk', 'jev', await sub(db, 'Zuivel & eieren')]);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });

  test('the product call fails without a model: the line keeps Jev\'s subcategory and no product, as before', async () => {
    const { db, items } = await lidl(['BIO HV MELK']);
    const inner = classifierFetch(answer({}), []);
    const f = (async (url: string, init: { body: string }) => {
      if (Object.keys(JSON.parse(init.body).questions).some((k) => k.startsWith('p'))) throw new Error('offline');
      return inner(url, init as RequestInit);
    }) as unknown as typeof fetch;
    expect(await classifyItems(db, items, { fetchImpl: f })).toEqual({ classified: 1, needsReview: 0, llmCalls: 0 });
    expect((await db.select().from(receiptItems))[0]).toMatchObject({ productId: null, kindSource: 'jev' });
  });
});

describe('H3: questions and logging', () => {
  test('logged as receiptProduct, a Jev task, counted in Diagnose with the other item calls', async () => {
    const { db, items } = await lidl(['BIO HV MELK']);
    await classifyItems(db, items, { fetchImpl: classifierFetch(answer({ 'BIO HV MELK': { choice: 'halfvolle melk', confidence: 0.9 } }), []) });
    expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['itemKinds', 'itemKinds.jev@v1'], ['receiptProduct', 'receiptProduct.jev@v1']]);
    expect(CLASSIFIER_TASKS).toContain('receiptProduct');
    expect(aiCallsPerTask({ itemKinds: 1, receiptProduct: 2 }, 'en')).toBe('Per task: Classify items 3');
  });

  test('on the recorded H3 set the act band is at least 90 % right', async () => {
    const q = (c: EvalCase, path: string) => productQuestion(path, (c.state as { subcategory: string }).subcategory, (c.options ?? []).filter((o) => o !== NEW_PRODUCT));
    const r = await runEval(h3 as unknown as EvalSet, q, h3Answers as RecordedResponse);
    expect(r.perBand.act.accuracy).toBeGreaterThanOrEqual(0.9);
  });

  test('a known product named "new" is never offered (it is the none-option)', () => {
    expect(Object.keys((productQuestion('p0', 'Zuivel & eieren', ['halfvolle melk', 'new']) as any).options)).toEqual(['halfvolle melk', 'new']);
    expect((productQuestion('p0', 'Zuivel & eieren', ['new']) as any).options.new).toMatch(/None of the known products/);
  });
});
