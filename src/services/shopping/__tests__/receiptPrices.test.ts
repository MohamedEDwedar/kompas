import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { priceVerdicts, receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, createList } from '@/data/repos/shopping';
import { createReceiptPriceSource } from '@/integrations/prices/providers/receipts';
import { fakeQuote, fakeSource } from '@/integrations/prices/testing';
import { classifierFetch, type Sent } from '@/test-utils/classifierFetch';
import { judgeEquivalence, readVerdicts } from '../equivalence';
import { runPriceCheck } from '../priceCheck';
import { buildPriceModel, cachedListQuotes } from '../prices';

// Clarity C11 step 3, the whole way of a check: the owner's receipts beside a shop's app, from the search to the counted price.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? mockKey : null)) }));
beforeEach(() => { mockKey = 'ts-key'; });

const NOW = new Date('2026-10-05T10:00:00Z');

/** A list with one item: the product halfvolle melk, or words of the owner's own (`typed`). */
async function setup(typed?: string) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const melk = await upsertProduct(db, 'halfvolle melk', sub.id, 'l');
  const buy = async (merchant: string, day: string, name: string, cents: number, litres: number | null, o: Partial<typeof receiptItems.$inferInsert> = {}) => {
    const r = await insertReceipt(db, { source: 'photo', store: null, totalCents: cents, imagePath: null, rawJson: '{}', merchant, purchasedAt: day }, [{ name, qty: 1, unitPriceCents: cents, lineTotalCents: cents, discountCents: 0 }]);
    await db.update(receiptItems).set({ productId: melk, quantityNorm: litres, unitNorm: litres == null ? null : 'l', ...o }).where(eq(receiptItems.id, r.itemIds[0]));
  };
  const listId = await createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: ['ah', 'lidl', 'plus'] }, NOW);
  const itemId = await addItem(db, { listId, text: typed ?? 'melk', productId: typed ? null : melk, origin: 'typed' }, NOW);
  const sent: Sent[] = [];
  const web = jest.fn(async () => { throw new Error('no network'); });
  const app = fakeSource({ id: 'ah', stores: ['ah'], search: async () => [fakeQuote('ah', 'AH Halfvolle melk', { priceCents: 129, unit: 'l', sizeNorm: 1, sourceId: 'ah' })] });
  const check = async () => {
    const r = await runPriceCheck(db, listId, { fetch: web as unknown as typeof fetch, now: NOW, sources: [app, createReceiptPriceSource(() => db)] });
    const { wanted, found, items } = await cachedListQuotes(db, listId, NOW);
    await judgeEquivalence(db, wanted, r.quotes, { fetch: classifierFetch(() => ({ yes: 0.9 }), sent) });
    const model = buildPriceModel(items.map((i) => ({ id: i.id, qty: i.qty, unit: i.unit })), await readVerdicts(db, wanted, found), null, '2026-10-05', wanted);
    return { r, item: model.items.get(itemId)! };
  };
  return { db, buy, check, sent, web };
}

test('a shop without a current price is counted at what was paid there; a shop\'s own current price stays; a price of 91 days ago is none', async () => {
  const { buy, check } = await setup();
  await buy('Lidl', '2026-09-03', 'HUISMERK HV MELK', 99, 1);
  await buy('Albert Heijn', '2026-09-10', 'AH HV MELK', 89, 1); // cheaper than the app says today, and older
  await buy('PLUS', '2026-07-06', 'PLUS HV MELK', 79, 1);
  const { item } = await check();
  expect(item.lines.map((l) => [l.store, l.cents, l.chosen.kind, l.chosen.fetchedAt, l.state])).toEqual([
    ['lidl', 99, 'receipt', '2026-09-03', 'single'],
    ['ah', 129, 'app', '2026-10-04T08:00:00.000Z', 'single'],
  ]);
  expect(item.alternatives).toEqual([]); // Albert Heijn's old receipt is not offered beside its app
});

test('a receipt line leaves the phone nowhere: no request for it, no question about it, no verdict kept', async () => {
  const { db, buy, check, sent, web } = await setup();
  await buy('Lidl', '2026-09-03', 'HUISMERK HV MELK', 99, 1);
  await buy('PLUS', '2026-09-04', 'PLUSMERK HV MELK', 95, null);
  const { r } = await check();
  expect(web).not.toHaveBeenCalled();
  expect(r.requests).toBe(1); // the app's
  expect(sent.reduce((n, s) => n + Object.keys(s.questions).length, 0)).toBe(1); // about the app's product
  expect(JSON.stringify(sent)).not.toMatch(/HV MELK|HUISMERK|PLUSMERK/i);
  expect((await db.select().from(priceVerdicts)).map((v) => v.titleNorm)).toEqual(['ah halfvolle melk']);
});

test('without an AI key a receipt line counts all the same, though its printed name is not the product\'s', async () => {
  mockKey = null;
  const { buy, check, sent } = await setup();
  await buy('Lidl', '2026-09-03', 'HUISMERK HV MELK', 99, 1);
  const { item } = await check();
  expect(sent).toEqual([]);
  expect(item.best).toMatchObject({ store: 'lidl', cents: 99, chosen: { kind: 'receipt' } });
});

test('a pack of another size is shown and not counted; so is a line without a size when the usual size is known', async () => {
  const { buy, check } = await setup();
  await buy('Albert Heijn', '2026-09-01', 'AH HV MELK', 125, 1);
  await buy('Albert Heijn', '2026-09-08', 'AH HV MELK', 125, 1); // a litre is what is usually bought
  await buy('Lidl', '2026-09-20', 'HUISMERK HV MELK 0,5L', 59, 0.5);
  await buy('PLUS', '2026-09-20', 'PLUSMERK HV MELK', 69, null);
  const { item } = await check();
  expect(item.lines.map((l) => l.store)).toEqual(['ah']);
  expect(item.alternatives.map((q) => [q.store, q.priceCents])).toEqual([['lidl', 59], ['plus', 69]]);
});

test('the usual size counts although another size was bought there later; that one is not offered beside it', async () => {
  const { buy, check } = await setup();
  await buy('Lidl', '2026-08-20', 'HUISMERK HV MELK', 98, 1);
  await buy('Lidl', '2026-09-01', 'HUISMERK HV MELK', 99, 1);
  await buy('Lidl', '2026-09-20', 'HUISMERK HV MELK 0,5L', 59, 0.5);
  const { item } = await check();
  expect(item.lines.filter((l) => l.store === 'lidl').map((l) => [l.cents, l.chosen.fetchedAt])).toEqual([[99, '2026-09-01']]);
  expect(item.alternatives).toEqual([]);
});

test('a guessed product is no price, although it is the cheapest line', async () => {
  const { buy, check } = await setup();
  await buy('Lidl', '2026-09-03', 'KOFFIEMELK', 69, null, { needsReview: 1 });
  const { item } = await check();
  expect(item.lines.map((l) => [l.store, l.cents])).toEqual([['ah', 129]]);
  expect(item.alternatives).toEqual([]);
});

test('"Cola 1,5 L" typed on the list: half a litre is shown and not counted, one and a half litre counts', async () => {
  mockKey = null;
  const { buy, check } = await setup('Cola 1,5 L');
  const own = { productId: null, quantityNorm: null, unitNorm: null }; // not sorted yet: only the printed names
  await buy('Lidl', '2026-09-20', 'COLA 0,5L', 79, null, own);
  await buy('PLUS', '2026-09-10', 'COLA 1,5L', 189, null, own);
  const { item } = await check();
  expect(item.lines.map((l) => [l.store, l.cents, l.chosen.sizeNorm])).toEqual([['plus', 189, 1.5]]);
  expect(item.alternatives.filter((q) => q.kind === 'receipt').map((q) => [q.store, q.priceCents])).toEqual([['lidl', 79]]);
});
