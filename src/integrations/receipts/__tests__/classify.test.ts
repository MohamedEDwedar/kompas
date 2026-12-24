import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { findAlias, listProducts, subcategoryByName, upsertAlias, upsertProduct } from '@/data/repos/products';
import { insertReceipt, getReceipt } from '@/data/repos/receipts';
import { receiptItems, receipts, corrections } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { nameNorm } from '@/normalise/item';
import answer from '../../../../tests/fixtures/llm/items.json';
import { normaliseLidl } from '../providers/lidl/normalise';
import { classifyItems, classifyPending, correctItem } from '../classify';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key: the model classifies (Task 4b)

const bodies: any[] = [];
const reply = (rows: object[]) => (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(rows) } }] }) }; }) as unknown as typeof fetch;
const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;

async function setup(names: string[]) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const fruit = (await subcategoryByName(db, 'boodschappen', 'Fruit'))!;
  await upsertAlias(db, 'bananen', await upsertProduct(db, 'banaan', fruit, 'kg'), 'Lidl', 'llm');
  const [r] = await db.insert(receipts).values({ source: 'photo', merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 747, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
  const ids = await db.insert(receiptItems).values(names.map((name) => ({ receiptId: r.id, name, nameNorm: nameNorm(name), lineTotalCents: 100 }))).returning({ id: receiptItems.id });
  return { db, ids: ids.map((i) => i.id), fruit };
}

beforeEach(() => { bodies.length = 0; });

test('alias hit needs no LLM; misses are batched once; near-duplicate product merges', async () => {
  const { db, ids } = await setup(['Bananen 1kg', 'Bio bananen', 'Doritos nacho', '<onleesbaar>']);
  const r = await classifyItems(db, [
    { receiptItemId: ids[0], name: 'Bananen 1kg', store: 'Lidl', priceCents: 179 },
    { receiptItemId: ids[1], name: 'Bio bananen', store: 'AH', priceCents: 249 },
    { receiptItemId: ids[2], name: 'Doritos nacho', store: 'AH', priceCents: 219 },
    { receiptItemId: ids[3], name: '<onleesbaar>', store: 'AH', priceCents: 100 },
  ], { fetchImpl: reply(answer) });
  expect(r).toEqual({ classified: 4, needsReview: 1, llmCalls: 1 });
  expect((await findAlias(db, nameNorm('Bio bananen')))!.productId).toBe((await findAlias(db, 'bananen'))!.productId);
  // The model saw only the misses, with the subcategory list and the known products.
  const sent = JSON.parse(bodies[0].messages[1].content.split('\n')[0]);
  expect(sent.items.map((i: any) => i.name_norm)).toEqual(['biologisch bananen', 'doritos nacho', 'onleesbaar']);
  expect(sent.SUBCATEGORIES).toContain('Snacks & zoet');
  expect(sent.KNOWN_PRODUCTS).toEqual({ Fruit: ['banaan'] });
  const rows = await db.select().from(receiptItems).orderBy(receiptItems.id);
  expect(rows.map((i) => [i.canonicalName, i.itemKind, i.quantityNorm, i.unitNorm, i.needsReview])).toEqual([
    ['banaan', 'fresh', 1, 'kg', 0],
    ['banaan', 'fresh', null, null, 0],
    ['tortilla chips', 'snack', null, null, 0],
    [null, 'other', null, null, 1],
  ]);
  expect((await listProducts(db)).map((p) => p.canonicalName).sort()).toEqual(['banaan', 'tortilla chips']);
});

test('a short name never merges into a different product (ui is not ei)', async () => {
  const { db, ids } = await setup(['Uien 1kg']);
  const groente = (await subcategoryByName(db, 'boodschappen', 'Groente'))!;
  await upsertProduct(db, 'ei', (await subcategoryByName(db, 'boodschappen', 'Zuivel & eieren'))!, 'pc');
  await classifyItems(db, [{ receiptItemId: ids[0], name: 'Uien 1kg', store: 'AH', priceCents: 129 }], { fetchImpl: reply([{ name_norm: 'uien', product_canonical: 'ui', subcategory: 'Groente', confidence: 0.95 }]) });
  const [row] = await db.select().from(receiptItems);
  expect([row.canonicalName, row.subcategoryId]).toEqual(['ui', groente]);
});

test('a subcategory outside the list goes to review as Onbekend', async () => {
  const { db, ids } = await setup(['Iets raars']);
  const r = await classifyItems(db, [{ receiptItemId: ids[0], name: 'Iets raars', store: 'AH', priceCents: 99 }], { fetchImpl: reply([{ name_norm: 'iets raars', product_canonical: 'iets', subcategory: 'Speelgoed', confidence: 0.9 }]) });
  expect(r.needsReview).toBe(1);
  const [row] = await db.select().from(receiptItems);
  expect(row.subcategoryId).toBe(await subcategoryByName(db, 'boodschappen', 'Onbekend'));
  expect(row.productId).toBeNull();
});

test('LLM unreachable: items stay unclassified and classifyPending picks them up later', async () => {
  const { db, ids } = await setup(['Doritos nacho']);
  const r = await classifyItems(db, [{ receiptItemId: ids[0], name: 'Doritos nacho', store: 'AH', priceCents: 219 }], { fetchImpl: offline });
  expect(r).toEqual({ classified: 0, needsReview: 0, llmCalls: 0 });
  expect((await db.select().from(receiptItems))[0].subcategoryId).toBeNull();
  await classifyPending(db, { fetchImpl: reply([answer[1]]) });
  expect((await db.select().from(receiptItems))[0].canonicalName).toBe('tortilla chips');
  await classifyPending(db, { fetchImpl: reply([]) });
  expect(bodies).toHaveLength(1); // nothing left to ask
});

test('classifyPending names no receipt when it sorted nothing, so nothing is checked off', async () => {
  const { db } = await setup(['Doritos nacho']);
  expect(await classifyPending(db, { fetchImpl: offline })).toEqual({ receiptIds: [] });
  expect((await classifyPending(db, { fetchImpl: reply([answer[1]]) })).receiptIds).toHaveLength(1);
});

test('a manual correction wins, is re-applied to the same name and is recorded', async () => {
  const { db, ids } = await setup(['Doritos nacho', 'DORITOS NACHO']);
  await classifyItems(db, ids.map((id, i) => ({ receiptItemId: id, name: i ? 'DORITOS NACHO' : 'Doritos nacho', store: 'AH', priceCents: 219 })), { fetchImpl: reply([answer[1]]) });
  const snacks = (await subcategoryByName(db, 'boodschappen', 'Snacks & zoet'))!;
  expect(await correctItem(db, ids[0], 'nacho chips', snacks)).toEqual({ reapplied: 2 });
  expect((await db.select().from(receiptItems)).map((i) => i.canonicalName)).toEqual(['nacho chips', 'nacho chips']);
  expect(await findAlias(db, 'doritos nacho')).toMatchObject({ source: 'manual' });
  // An LLM answer never overwrites the owner's alias.
  const [r2] = await db.select({ id: receipts.id }).from(receipts);
  const [extra] = await db.insert(receiptItems).values({ receiptId: r2.id, name: 'Doritos Nacho', lineTotalCents: 219 }).returning({ id: receiptItems.id });
  await classifyItems(db, [{ receiptItemId: extra.id, name: 'Doritos Nacho', store: 'AH', priceCents: 219 }], { fetchImpl: reply([answer[1]]) });
  expect((await db.select().from(receiptItems).where(eq(receiptItems.id, extra.id)))[0].canonicalName).toBe('nacho chips');
  expect((await db.select().from(corrections)).map((c) => c.task)).toEqual(['itemKinds']);
});

// "2 × Bananen 1kg" is 2 kg for its line total, so a price per kilo stays right when a line has a count.
test('the normalised quantity counts the line: pack size × qty', async () => {
  const { db, ids } = await setup(['Bananen 1kg', 'Halfvolle melk']);
  await db.update(receiptItems).set({ qty: 2 }).where(eq(receiptItems.id, ids[0]));
  await db.update(receiptItems).set({ qty: 3 }).where(eq(receiptItems.id, ids[1]));
  await classifyItems(db, [
    { receiptItemId: ids[0], name: 'Bananen 1kg', store: 'Lidl', priceCents: 358 },
    { receiptItemId: ids[1], name: 'Halfvolle melk', store: 'AH', priceCents: 387 },
  ], { fetchImpl: reply([{ name_norm: 'halfvolle melk', product_canonical: 'halfvolle melk', subcategory: 'Zuivel & eieren', unit: 'l', quantity: 1.5, confidence: 0.95 }]) });
  const rows = await db.select().from(receiptItems).orderBy(receiptItems.id);
  expect(rows.map((i) => [i.quantityNorm, i.unitNorm])).toEqual([[2, 'kg'], [4.5, 'l']]);
});

// Shops repair Task 12: prices — the line total is what the item cost; a weighed line keeps its price per kg.
test('a weighed line (the real 8683 Bananen) keeps qty in kg and its price per kg; the line total is qty x unit price within a cent', async () => {
  const { db } = await setup(['x']);
  const r = normaliseLidl({ id: 'real-8683', date: '2026-09-06', totalAmount: 86.83, htmlPrintedReceipt: require('fs').readFileSync(require('path').join(__dirname, '../../../../tests/fixtures/lidl/lidl-8683.html'), 'utf8') });
  const { id } = await insertReceipt(db, { source: 'lidl', merchant: 'Lidl', store: null, purchasedAt: '2026-09-06', totalCents: r.total_cents, imagePath: null, rawJson: null },
    r.items.map((i) => ({ name: i.name, qty: i.qty, unitPriceCents: i.unit_price_cents, lineTotalCents: i.line_total_cents, discountCents: i.discount_cents })));
  const item = (await getReceipt(db, id))!.items.find((i) => i.name === 'Bananen')!;
  expect([item.qty, item.priceCents]).toEqual([1.542, 214]);
  const [row] = await db.select({ unit: receiptItems.unitPriceCents }).from(receiptItems).where(eq(receiptItems.id, item.id));
  expect(row.unit).toBe(139);
  expect(Math.abs(Math.round(item.qty * row.unit!) - item.priceCents)).toBeLessThanOrEqual(1);
});

// Shops repair Task 12: the batched alias-hit write sets every field writeItem set, per row.
test('alias hits are written in one batch with every field', async () => {
  const { db, ids, fruit } = await setup(['Bananen 1kg', 'Halfvolle melk']);
  const zuivel = (await subcategoryByName(db, 'boodschappen', 'Zuivel & eieren'))!;
  const melk = await upsertProduct(db, 'halfvolle melk', zuivel, 'l');
  await upsertAlias(db, nameNorm('Halfvolle melk'), melk, 'AH', 'llm');
  const banaan = (await findAlias(db, 'bananen'))!.productId;
  await db.update(receiptItems).set({ qty: 2, needsReview: 1 }).where(eq(receiptItems.id, ids[0]));
  const r = await classifyItems(db, [
    { receiptItemId: ids[0], name: 'Bananen 1kg', store: 'Lidl', priceCents: 358 },
    { receiptItemId: ids[1], name: 'Halfvolle melk', store: 'AH', priceCents: 100 },
  ]);
  expect(r.classified).toBe(2);
  const rows = await db.select().from(receiptItems).orderBy(receiptItems.id);
  expect(rows.map((i) => [i.productId, i.canonicalName, i.subcategoryId, i.itemKind, i.kindSource, i.quantityNorm, i.unitNorm, i.needsReview])).toEqual([
    [banaan, 'banaan', fruit, 'fresh', 'alias', 2, 'kg', 0],
    [melk, 'halfvolle melk', zuivel, 'staple', 'alias', null, null, 0],
  ]);
});
