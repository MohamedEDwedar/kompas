import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { buildPerfSeed, type PerfSeed } from '@/data/__tests__/perfSeed';
import { seedTaxonomy } from '@/data/seed';
import { insertReceipt } from '@/data/repos/receipts';
import { upsertAlias, upsertProduct } from '@/data/repos/products';
import { setWordLink, wordLink } from '@/data/repos/shopping';
import { llmCalls, products, subcategories } from '@/data/schema';
import { bandsFor } from '@/integrations/classifier';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { classifierFetch, type Sent } from '@/test-utils/classifierFetch';
import { productCandidates, resolveTyped } from '../addItem';
import { LIST_WORD_TASK } from '../shoppingQuestions';

let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? mockKey : null)) }));
const setKey = (k: string | null) => { mockKey = k; };
beforeEach(() => setKey('ts-key'));

async function productsDb() {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories);
  const milk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const choc = await upsertProduct(db, 'Melkchocolade', sub.id, 'pc');
  await db.update(products).set({ nameEn: 'Milk' }).where(eq(products.id, milk));
  await db.update(products).set({ nameEn: 'Milk chocolate' }).where(eq(products.id, choc));
  return { db, raw, milk, choc, sub: sub.id };
}
const keysOf = (o: object) => Object.keys(o).sort();

test('Review Focus 5: "milk" finds the Dutch product through nameEn; no key and one close candidate links', async () => {
  const { db } = await productsDb();
  setKey(null);
  const c = await productCandidates(db, 'milk');
  expect(c[0]).toMatchObject({ canonicalName: 'Halfvolle melk', nameEn: 'Milk' });
  expect(await resolveTyped(db, 'milk')).toEqual({ kind: 'linked', productId: c[0].productId });
});

test('without a key several close candidates are offered as a pick', async () => {
  const { db } = await productsDb();
  setKey(null);
  const r = await resolveTyped(db, 'mel');
  expect(r.kind).toBe('pick');
  if (r.kind === 'pick') expect(r.options.length).toBeLessThanOrEqual(3);
});

test('bands: 0.85 links and remembers, 0.60 picks, 0.40 and none are free', async () => {
  expect(bandsFor(LIST_WORD_TASK)).toEqual({ act: 0.8, ask: 0.5 });
  for (const [confidence, expected] of [[0.85, 'linked'], [0.6, 'pick'], [0.4, 'free']] as const) {
    const { db } = await productsDb();
    const sent: Sent[] = [];
    const r = await resolveTyped(db, 'melk', { fetch: classifierFetch(() => ({ choice: 'c0', confidence }), sent) });
    expect(r.kind).toBe(expected);
    expect(await wordLink(db, 'melk')).toEqual(expected === 'linked' ? expect.objectContaining({ source: 'ai', confidence }) : null);
  }
});

test('a pick puts the classifier\'s choice first', async () => {
  const { db } = await productsDb();
  const r = await resolveTyped(db, 'melk', { fetch: classifierFetch(() => ({ choice: 'c1', confidence: 0.6 }), []) });
  const first = (await productCandidates(db, 'melk'))[1];
  expect(r.kind === 'pick' && r.options[0].productId).toBe(first.productId);
});

test('a remembered link returns linked with no classify call; a manual link beats an ai answer', async () => {
  const { db, choc } = await productsDb();
  const sent: Sent[] = [];
  const f = classifierFetch(() => ({ choice: 'c0', confidence: 0.95 }), sent);
  await setWordLink(db, 'melk', choc, 'manual', null);
  expect(await resolveTyped(db, 'Melk', { fetch: f })).toEqual({ kind: 'linked', productId: choc });
  expect(sent).toEqual([]);
  await setWordLink(db, 'melk', 1, 'ai', 0.9); // never replaces the manual link
  expect((await wordLink(db, 'melk'))?.productId).toBe(choc);
});

test('the answer none at 0.95 is free', async () => {
  const { db } = await productsDb();
  expect(await resolveTyped(db, 'melk', { fetch: classifierFetch(() => ({ choice: 'none', confidence: 0.95 }), []) })).toEqual({ kind: 'free' });
});

test('the request state holds only the typed word and each candidate\'s name, unit, lastStore and lastBought', async () => {
  const { db, raw, milk } = await productsDb();
  const { id: receiptId } = await insertReceipt(db, { source: 'ah', merchant: 'Albert Heijn', store: null, purchasedAt: '2026-09-20T10:00:00Z', totalCents: 129, imagePath: null, rawJson: 'RAW', status: 'parsed' }, [{ name: 'AH HV MELK', qty: 1, unitPriceCents: null, lineTotalCents: 129, discountCents: 0 }]);
  expect(receiptId).toBeGreaterThan(0);
  raw.prepare('update receipt_items set product_id = ?').run(milk);
  const sent: Sent[] = [];
  await resolveTyped(db, 'melk', { fetch: classifierFetch(() => ({ choice: 'none', confidence: 0.3 }), sent) });
  expect(sent).toHaveLength(1);
  const [only] = Object.values(sent[0].state as Record<string, { typed: string; candidates: object[] }>);
  expect(keysOf(only)).toEqual(['candidates', 'typed']);
  expect(only.typed).toBe('melk');
  for (const c of only.candidates) expect(keysOf(c)).toEqual(['lastBought', 'lastStore', 'name', 'unit']);
  expect(only.candidates.find((c: any) => c.name === 'Halfvolle melk')).toEqual({ name: 'Halfvolle melk', unit: 'l', lastStore: 'Albert Heijn', lastBought: '2026-09-20' });
  expect((await db.select().from(llmCalls))[0]).toMatchObject({ task: 'listWord', promptVersion: 'listWord@v1' });
});

test('no products at all is free and sends nothing', async () => {
  const { db } = makeTestDb();
  const sent: Sent[] = [];
  expect(await resolveTyped(db, 'melk', { fetch: classifierFetch(() => ({ choice: 'c0', confidence: 0.9 }), sent) })).toEqual({ kind: 'free' });
  expect(sent).toEqual([]);
});

test('a rate-limited classifier falls back to the rule path', async () => {
  const { db } = await productsDb();
  const r = await resolveTyped(db, 'milk', { fetch: failingClassifierFetch('rateLimited') });
  expect(r.kind).toBe('linked');
});

test('an alias and an Arabic name find the product too', async () => {
  const { db, raw, milk } = await productsDb();
  await db.update(products).set({ nameAr: 'حليب' }).where(eq(products.id, milk));
  await upsertAlias(db, 'hv melk ah', milk, null, 'llm');
  expect((await productCandidates(db, 'حليب'))[0].productId).toBe(milk);
  expect((await productCandidates(db, 'hv melk ah'))[0].productId).toBe(milk);
  expect(await productCandidates(db, '100%_')).toEqual([]); // LIKE wildcards are escaped
});

describe('perf seed', () => {
  let seed: PerfSeed;
  beforeAll(async () => { seed = await buildPerfSeed(); }, 60_000);
  test('productCandidates: <= 10 ms, one pre-filter statement plus one history statement', async () => {
    const spy = jest.spyOn(seed.raw, 'prepare');
    await productCandidates(seed.db, 'product 7'); // warm-up
    spy.mockClear();
    const t0 = performance.now();
    const c = await productCandidates(seed.db, 'product 7');
    const ms = performance.now() - t0;
    expect(c.length).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(ms).toBeLessThanOrEqual(10 * Number(process.env.KOMPAS_PERF_SCALE ?? 1));
  });
});
