import { demoPriceModel } from '@/data/demo/listPrices';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, createList, saveQuotes } from '@/data/repos/shopping';
import { pickPerSource } from '../packs';
import { buildPriceModel, cachedListQuotes } from '../prices';
import type { Judged } from '../equivalence';
import { fakeQuote } from '@/integrations/prices/testing';

// Shopping list Task 17: what the quotes of a list say, as numbers (the demo's quotes land on the frames' figures).
const NOW = '2026-09-19';
const use = (...qs: ReturnType<typeof fakeQuote>[]): Judged[] => qs.map((quote) => ({ quote, verdict: 'use', yes: null }));

describe('the demo prices land on the frames', () => {
  const m = demoPriceModel('prices')!;
  test('three plans with their totals and savings against Albert Heijn', () => {
    expect(m.plans.two_stores).toMatchObject({ totalCents: 3493, savingCents: 702, priced: 11, unpriced: 1, notHere: [] });
    expect(m.plans.per_item).toMatchObject({ totalCents: 3463, savingCents: 732 });
    expect(m.plans.one_store).toMatchObject({ totalCents: 4073, savingCents: 122 });
    expect(Object.keys(m.plans.two_stores.byStore).sort()).toEqual(['ah', 'lidl']);
  });
  test('Kipfilet: the 25 % offer applied and the two sources confirm; Eieren: the sources differ and the app counts; Tahin has no price', () => {
    const kip = m.items.get(4)!;
    expect(kip.best).toMatchObject({ store: 'ah', cents: 487, state: 'confirmed', offerApplied: true });
    const eieren = m.items.get(5)!;
    expect(eieren.lines.find((l) => l.store === 'ah')).toMatchObject({ cents: 289, state: 'differs' });
    expect(eieren.lines.find((l) => l.store === 'ah')!.chosen.kind).toBe('app');
    expect(m.items.get(12)!.best).toBeNull();
  });
  test('a product found that is not counted is an alternative and is in no total', () => {
    const appelsap = m.items.get(9)!;
    expect(appelsap.alternatives).toHaveLength(1);
    expect(appelsap.lines.map((l) => l.store).sort()).toEqual(['ah', 'jumbo']);
    expect(m.items.get(7)!.best).toMatchObject({ store: 'lidl', cents: 300, offerApplied: true }); // 2 for € 3 over a quantity of 2
    expect(m.items.get(8)!.best).toMatchObject({ cents: 1049, offerApplied: false }); // 2nd half price needs two
  });
});

describe('buildPriceModel', () => {
  test('an offer that ended before the shopping day is ignored; the cheapest store is the best line', () => {
    const offer = { kind: 'percent' as const, percent: 50, validFrom: null, validUntil: '2026-09-10', text: '50% korting' };
    const m = buildPriceModel([{ id: 1, qty: 1 }], new Map([[1, use(fakeQuote('ah', 'melk', { priceCents: 200, offer }), fakeQuote('lidl', 'melk', { priceCents: 150 }))]]), 'ah', NOW);
    expect(m.items.get(1)!.best).toMatchObject({ store: 'lidl', cents: 150 });
    expect(m.items.get(1)!.lines.find((l) => l.store === 'ah')).toMatchObject({ cents: 200, offerApplied: false });
    expect(m.plans.one_store.savingCents).toBe(50);
  });
  test('a receipt price stands in only where the shop has no current price of its own, and is never compared with one', () => {
    const paid = (store: string, title: string, priceCents: number) => fakeQuote(store, title, { priceCents, kind: 'receipt', sourceId: 'receipts', fetchedAt: '2026-09-03' });
    const judged: Judged[] = [...use(fakeQuote('ah', 'melk', { priceCents: 189 }), paid('ah', 'HV MELK', 99), paid('lidl', 'HUISMERK MELK', 120)),
      { quote: paid('ah', 'HV MELK 0,5L', 60), verdict: 'alternative', yes: null }, { quote: paid('aldi', 'MELK', 70), verdict: 'alternative', yes: null }];
    const p = buildPriceModel([{ id: 1, qty: 2 }], new Map([[1, judged]]), 'ah', NOW).items.get(1)!;
    expect(p.lines.map((l) => [l.store, l.cents, l.state, l.quotes.map((q) => q.kind)])).toEqual([['lidl', 240, 'single', ['receipt']], ['ah', 378, 'single', ['app']]]);
    expect(p.alternatives.map((q) => q.store)).toEqual(['aldi']); // beside Albert Heijn's own price its old receipts say nothing
  });
  test('no size is known: the newest of the sizes that were bought is the price, as it was the last thing paid there', () => {
    const paid = (sizeNorm: number, priceCents: number, fetchedAt: string) => fakeQuote('lidl', 'COLA', { priceCents, sizeNorm, unit: 'l', kind: 'receipt', sourceId: 'receipts', fetchedAt });
    const p = buildPriceModel([{ id: 1, qty: 1 }], new Map([[1, use(paid(1.5, 189, '2026-08-01'), paid(2, 229, '2026-08-20'), paid(0.5, 79, '2026-09-03'))]]), null, NOW).items.get(1)!;
    expect(p.lines.map((l) => [l.cents, l.chosen.fetchedAt])).toEqual([[79, '2026-09-03']]);
    expect(p.alternatives).toEqual([]);
  });
  test('items without a counted price are in no plan and counted as unpriced', () => {
    const m = buildPriceModel([{ id: 1, qty: 1 }, { id: 2, qty: 1 }], new Map([[1, use(fakeQuote('ah', 'a'))], [2, [{ quote: fakeQuote('ah', 'b'), verdict: 'alternative', yes: 0.6 }]]]), null, NOW);
    expect(m.plans.two_stores).toMatchObject({ priced: 1, unpriced: 1, totalCents: 100, savingCents: null });
    expect(m.items.get(2)).toMatchObject({ best: null });
    expect(m.items.get(2)!.alternatives).toHaveLength(1);
  });
});

describe('the product counted within a store', () => {
  const eggs = (sourceId: string, size: number, cents: number) => fakeQuote('jumbo', `Eieren ${size}`, { sourceId, kind: sourceId === 'jumbo' ? 'app' : 'file', sizeNorm: size, unit: 'pc', priceCents: cents });
  const six = eggs('jumbo', 6, 249), twelve = eggs('jumbo', 12, 375), thirty = eggs('jumbo', 30, 849);
  const model = (w?: { unit: 'pc'; sizeNorm: number | null }) => buildPriceModel([{ id: 1, qty: 1 }], new Map([[1, use(thirty, six, twelve)]]), null, NOW, w ? new Map([[1, { name: 'ei', ...w }]]) : undefined).items.get(1)!.best!;

  test('no size wanted: the median pack; a size wanted: the closest, then the lowest price', () => {
    expect(model().chosen.sizeNorm).toBe(12); // no size: the median pack, not the smallest
    expect(model({ unit: 'pc', sizeNorm: null }).chosen.sizeNorm).toBe(12);
    expect(model({ unit: 'pc', sizeNorm: 12 })).toMatchObject({ cents: 375 });
    expect(model({ unit: 'pc', sizeNorm: 30 })).toMatchObject({ cents: 849 });
    expect(model({ unit: 'pc', sizeNorm: 10 }).chosen.sizeNorm).toBe(12); // 12 is 2 away, 6 is 4
  });

  test('no size known: the median-sized quote of the most common unit, the cheaper on a tie; quotes without a size only when none has one', () => {
    const at = (qs: ReturnType<typeof fakeQuote>[]) => pickPerSource(qs)[0];
    expect(at([eggs('jumbo', 6, 249), eggs('jumbo', 10, 330), eggs('jumbo', 12, 375), eggs('jumbo', 30, 849)]).sizeNorm).toBe(12);
    const milk = (size: number, cents: number) => fakeQuote('jumbo', `Melk ${size}`, { unit: 'l', sizeNorm: size, priceCents: cents });
    expect(at([milk(0.5, 82), milk(1, 109), milk(1, 99), milk(1.5, 150), milk(6, 500)])).toMatchObject({ sizeNorm: 1, priceCents: 99 });
    expect(at([fakeQuote('jumbo', 'Melk los', { priceCents: 50 }), milk(2, 200), milk(1, 100), fakeQuote('jumbo', 'Eieren', { unit: 'pc', sizeNorm: 6, priceCents: 70 })])).toMatchObject({ unit: 'l', sizeNorm: 2 }); // litres are most common; the median of 1, 2 is the upper
    expect(at([fakeQuote('jumbo', 'a', { priceCents: 300 }), fakeQuote('jumbo', 'b', { priceCents: 200 })]).priceCents).toBe(200);
  });

  test('a known usual size that no quote of the source can be compared with falls back to the median pack', () => {
    expect(pickPerSource([eggs('jumbo', 6, 249), eggs('jumbo', 12, 375), eggs('jumbo', 30, 849)], { unit: 'l', sizeNorm: 1 })[0].sizeNorm).toBe(12);
  });

  test('two packs as far as each other: the cheaper; a size in another unit counts for nothing', () => {
    expect(pickPerSource([eggs('jumbo', 10, 500), eggs('jumbo', 14, 400)], { unit: 'pc', sizeNorm: 12 })[0].priceCents).toBe(400);
    expect(pickPerSource([fakeQuote('ah', 'melk', { unit: 'l', sizeNorm: 1, priceCents: 200 }), fakeQuote('ah', 'melk 2', { unit: 'l', sizeNorm: 2, priceCents: 150 })], { unit: 'pc', sizeNorm: 1 })[0].priceCents).toBe(150);
  });

  test('a store line holds one quote per source; the other counted products of the store are alternatives, in no total', () => {
    const file = eggs('checkjebon', 12, 376);
    const m = buildPriceModel([{ id: 1, qty: 1 }], new Map([[1, use(thirty, six, twelve, file)]]), null, NOW, new Map([[1, { name: 'ei', unit: 'pc', sizeNorm: 12 }]])).items.get(1)!;
    expect(m.lines[0].quotes.map((q) => [q.sourceId, q.sizeNorm]).sort()).toEqual([['checkjebon', 12], ['jumbo', 12]]);
    expect(m.alternatives.map((q) => q.sizeNorm).sort((a, b) => a! - b!)).toEqual([6, 30]);
    expect(m.lines[0].cents).toBe(375);
  });

  test('crossCheck compares the sources on their picks, not on any quote', () => {
    const picks = pickPerSource([thirty, twelve, eggs('checkjebon', 12, 376), eggs('checkjebon', 30, 800)], { unit: 'pc', sizeNorm: 12 });
    expect(picks.map((q) => [q.sourceId, q.sizeNorm]).sort()).toEqual([['checkjebon', 12], ['jumbo', 12]]);
    const m = buildPriceModel([{ id: 1, qty: 1 }], new Map([[1, use(thirty, twelve, eggs('checkjebon', 12, 376), eggs('checkjebon', 30, 800))]]), null, NOW, new Map([[1, { name: 'ei', unit: 'pc', sizeNorm: 12 }]]));
    expect(m.items.get(1)!.best).toMatchObject({ cents: 375, state: 'confirmed' });
  });

  test('cachedListQuotes: the wanted size is the size usually bought (most common per pack), none without history', async () => {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
    const ei = await upsertProduct(db, 'ei', sub.id, null);
    const kaas = await upsertProduct(db, 'kaas', sub.id, null);
    const now = new Date('2026-10-04T12:00:00Z');
    const listId = await createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-10-01', endsOn: '2026-10-07', stores: ['jumbo'] }, now);
    await addItem(db, { listId, text: 'ei', productId: ei, origin: 'typed' }, now);
    await addItem(db, { listId, text: 'kaas', productId: kaas, origin: 'typed' }, now);
    const line = (qty: number, norm: number) => ({ name: 'x', qty, unitPriceCents: 100, lineTotalCents: 100 * qty, discountCents: 0, norm });
    const lines = [line(1, 12), line(2, 24), line(1, 6), line(1, 12)]; // 12, 12, 6 and 12 per pack
    const r = await insertReceipt(db, { source: 'photo', store: null, totalCents: 1, imagePath: null, rawJson: '{}', merchant: 'Jumbo', purchasedAt: '2026-09-01T10:00:00Z' }, lines.map(({ norm: _n, ...l }) => l));
    for (const [k, id] of r.itemIds.entries()) await db.update(receiptItems).set({ productId: ei, quantityNorm: lines[k].norm, unitNorm: 'pc' }).where(eq(receiptItems.id, id));
    const { wanted, items } = await cachedListQuotes(db, listId, now);
    expect(wanted.get(items[0].id)).toEqual({ name: 'ei', unit: 'pc', sizeNorm: 12 });
    expect(wanted.get(items[1].id)).toEqual({ name: 'kaas', unit: null, sizeNorm: null });
  });

  test('C1: only quotes of the price stores of the list count (another list or a removed store does not)', async () => {
    const { db } = makeTestDb();
    const now = new Date('2026-10-04T12:00:00Z');
    const listId = await createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-10-01', endsOn: '2026-10-07', stores: ['albert heijn', 'name:oost-west'] }, now);
    await addItem(db, { listId, text: 'ei', productId: null, origin: 'typed' }, now);
    const row = (storeKey: string) => ({ queryNorm: 'ei', storeKey, sourceId: `s-${storeKey}`, kind: 'app' as const, title: 'ei', sizeNorm: null, unit: null, priceCents: 100, unitPriceCents: null, offerJson: null, url: null, fetchedAt: now.toISOString(), cachedAt: now.toISOString() });
    await saveQuotes(db, [row('ah'), row('jumbo')]);
    const { items, found } = await cachedListQuotes(db, listId, now);
    expect(found.get(items[0].id)!.map((x) => x.store)).toEqual(['ah']);
  });

  test('C3: the unit of the item prices a kg item per kg against a pack in kg', () => {
    const quote = fakeQuote('ah', 'rijst', { sizeNorm: 0.4, unit: 'kg', priceCents: 400 });
    const m = buildPriceModel([{ id: 1, qty: 1.5, unit: 'kg' }], new Map([[1, use(quote)]]), null, NOW);
    expect(m.items.get(1)!.best!.cents).toBe(1500);
  });
});
