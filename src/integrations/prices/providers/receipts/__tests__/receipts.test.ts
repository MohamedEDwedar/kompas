import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { products, receiptItems, receipts, subcategories } from '@/data/schema';
import { nameNorm } from '@/normalise/item';
import type { PriceQuery } from '../../../types';
import { createReceiptPriceSource } from '../index';

// Clarity C11 step 3: what the owner paid is a price too, with its day. The names are invented.
const NOW = new Date('2026-10-05T10:00:00Z');
const noFetch = jest.fn(async () => { throw new Error('a receipt makes no request'); });
const melk: PriceQuery = { text: 'halfvolle melk', product: { name: 'halfvolle melk', unit: 'l', sizeNorm: null } };

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const [p] = await db.insert(products).values({ subcategoryId: sub.id, canonicalName: 'halfvolle melk', unit: 'l', createdAt: 't' }).returning({ id: products.id });
  /** One line of the product on a receipt of its own: 'HUISMERK HV MELK 1L' for 1,09 unless it says otherwise. */
  const buy = async (merchant: string, day: string, o: Partial<typeof receiptItems.$inferInsert> = {}, source = 'photo', checkNote: string | null = null) => {
    const [r] = await db.insert(receipts).values({ source, merchant, purchasedAt: day, totalCents: 0, status: 'confirmed', checkNote, createdAt: 't' }).returning({ id: receipts.id });
    const name = o.name ?? 'HUISMERK HV MELK 1L';
    await db.insert(receiptItems).values({ receiptId: r.id, productId: p.id, qty: 1, lineTotalCents: 109, quantityNorm: 1, unitNorm: 'l', name, nameNorm: nameNorm(name), ...o });
  };
  const source = createReceiptPriceSource(() => db);
  const search = (store: string, q = melk) => source.search(q, store, { fetch: noFetch as unknown as typeof fetch, now: NOW });
  return { buy, search, source };
}
afterEach(() => expect(noFetch).not.toHaveBeenCalled());

test('the newest line of the product at a shop is its price: one pack, before the discount, on the day of the receipt', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-09-20', { name: 'HUISMERK HV MELK 2L', qty: 2, lineTotalCents: 338, discountCents: 40, quantityNorm: 4 });
  await buy('Lidl', '2026-08-10', { name: 'HUISMERK HV MELK 2L', lineTotalCents: 159, quantityNorm: 2 });
  expect(await search('lidl')).toEqual([{ store: 'lidl', title: 'HUISMERK HV MELK 2L', sizeNorm: 2, unit: 'l', priceCents: 169, unitPriceCents: 85, kind: 'receipt', sourceId: 'receipts', fetchedAt: '2026-09-20' }]);
});

test('a photo of a receipt and a receipt from the app are one shop, and another shop keeps its own price', async () => {
  const { buy, search } = await setup();
  await buy('LIDL Utrecht', '2026-09-20', { lineTotalCents: 99 });
  await buy('Lidl Plus', '2026-09-22', { lineTotalCents: 105 }, 'lidl');
  await buy('Albert Heijn 1234', '2026-09-25', { lineTotalCents: 129 });
  expect((await search('lidl')).map((q) => [q.priceCents, q.fetchedAt])).toEqual([[105, '2026-09-22']]);
  expect((await search('ah')).map((q) => [q.store, q.priceCents])).toEqual([['ah', 129]]);
  expect(await search('jumbo')).toEqual([]);
});

test('a price of 90 days ago counts, the day before it does not', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-07-06');
  expect(await search('lidl')).toEqual([]);
  await buy('Lidl', '2026-07-07', { lineTotalCents: 119 });
  expect((await search('lidl')).map((q) => q.priceCents)).toEqual([119]);
});

test('a refund, a free line and a line without a quantity are no price', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-09-20', { lineTotalCents: -109 });
  await buy('Lidl', '2026-09-21', { lineTotalCents: 0 });
  await buy('Lidl', '2026-09-22', { qty: 0 });
  expect(await search('lidl')).toEqual([]);
});

// The review of steps 1 to 3 (S-3): nothing contradicts a wrong price at a shop that has only receipts.
test('a line that Kompas doubts is no price: a guessed product, a receipt that does not add up', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-09-01');
  await buy('Lidl', '2026-09-20', { name: 'KOFFIEMELK', lineTotalCents: 69, needsReview: 1 });
  await buy('Lidl', '2026-09-21', { lineTotalCents: 19 }, 'photo', '{"reason":"sum_mismatch","diffCents":90}');
  expect((await search('lidl')).map((q) => [q.priceCents, q.fetchedAt])).toEqual([[109, '2026-09-01']]);
  expect((await search('lidl', { text: 'koffiemelk' })).length).toBe(0);
});

test('a day that is still to come is misread: 3 Sep 2027 does not win from every later receipt; a receipt of today counts', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2027-09-03', { lineTotalCents: 59 });
  await buy('Lidl', '2026-10-06', { lineTotalCents: 60 });
  expect(await search('lidl')).toEqual([]);
  await buy('Lidl', '2026-10-05T09:30:00.000Z');
  expect((await search('lidl')).map((q) => q.priceCents)).toEqual([109]);
});

test('each size that was bought has its own newest price, the newest first', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-08-01', { lineTotalCents: 99 });
  await buy('Lidl', '2026-09-01', { lineTotalCents: 105 });
  await buy('Lidl', '2026-09-20', { name: 'HUISMERK HV MELK 0,5L', lineTotalCents: 65, quantityNorm: 0.5 });
  expect((await search('lidl')).map((q) => [q.sizeNorm, q.priceCents, q.fetchedAt])).toEqual([[0.5, 65, '2026-09-20'], [1, 105, '2026-09-01']]);
});

test('a line that is not sorted yet has the size that is printed in its name', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-09-20', { productId: null, name: 'COLA 1,5L', qty: 2, lineTotalCents: 258, quantityNorm: null, unitNorm: null });
  expect(await search('lidl', { text: 'Cola 1,5 L' })).toEqual([expect.objectContaining({ priceCents: 129, sizeNorm: 1.5, unit: 'l', unitPriceCents: 86 })]);
});

test('a weighed line is a price per kilo, not the price of a pack', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-09-20', { name: 'BANANEN', qty: 0.864, lineTotalCents: 129, quantityNorm: null, unitNorm: null });
  expect(await search('lidl')).toEqual([expect.objectContaining({ priceCents: 149, sizeNorm: 1, unit: 'kg', unitPriceCents: 149 })]);
});

test('a line without a size has none', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-09-20', { name: 'HUISMERK HV MELK', quantityNorm: null, unitNorm: null });
  expect(await search('lidl')).toEqual([expect.objectContaining({ priceCents: 109, sizeNorm: null, unit: null, unitPriceCents: null })]);
});

test('words the owner typed, with no product behind them, find the line printed that way, and no line without a name', async () => {
  const { buy, search } = await setup();
  await buy('Lidl', '2026-09-20', { productId: null });
  await buy('Lidl', '2026-09-21', { productId: null, name: '500 g', lineTotalCents: 1 });
  expect((await search('lidl', { text: 'Huismerk halfvolle melk' })).map((q) => q.priceCents)).toEqual([109]);
  expect(await search('lidl', { text: 'melk' })).toEqual([]);
  expect(await search('lidl', { text: '500 g' })).toEqual([]);
});

test('it answers for every shop a name can map to; a shop that is none of them gives nothing', async () => {
  const { buy, search, source } = await setup();
  await buy('Marktkraam', '2026-09-20');
  await buy('PLUS Centrum', '2026-09-20', { lineTotalCents: 115 });
  expect(source).toMatchObject({ id: 'receipts', kind: 'receipt' });
  expect(source.stores).toEqual(expect.arrayContaining(['ah', 'lidl', 'jumbo', 'plus', 'dirk', 'aldi', 'hoogvliet', 'dekamarkt', 'vomar']));
  expect((await search('plus')).map((q) => q.priceCents)).toEqual([115]);
  expect(await search('lidl')).toEqual([]);
});
