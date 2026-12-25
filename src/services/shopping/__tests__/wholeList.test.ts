import { like } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { demoPriceModel } from '@/data/demo/listPrices';
import { addItem, createList, getList, listItems, saveQuotes } from '@/data/repos/shopping';
import { settings } from '@/data/schema';
import { parseOffer } from '@/engine/offers';
import type { Plan } from '@/engine/plans';
import type { Quote } from '@/engine/priceTypes';
import { fakeQuote } from '@/integrations/prices/testing';
import { itemNorm } from '@/normalise/item';
import { loadListDetail } from '../detail';
import type { Judged, Wanted } from '../equivalence';
import { defaultPlan, thirdStopSaves, worthSplitting } from '../planChoice';
import { buildPriceModel, choosePlan, clearPlan, listPriceModel, type PriceModel } from '../prices';

// Clarity C11 step 4: a whole list from the quotes the shops gave. Hand-worked, in cents; a, b and c are shops.
const DAY = '2026-10-05';
const at = (store: string, priceCents: number, over: Partial<Quote> = {}): Judged => ({ quote: fakeQuote(store, 'x', { priceCents, ...over }), verdict: 'use', yes: null });
/** Another product the shop has for it: shown, not counted. */
const other = (store: string, priceCents: number): Judged => ({ ...at(store, priceCents), verdict: 'alternative' });
/** One row per product. */
const model = (rows: Judged[][], o: { qty?: number[]; usual?: string; wanted?: Record<number, Wanted>; whole?: boolean } = {}): PriceModel =>
  buildPriceModel(rows.map((_, n) => ({ id: n + 1, qty: o.qty?.[n] ?? 1 })), new Map(rows.map((r, n) => [n + 1, r])), o.usual ?? null, DAY, o.wanted && new Map(Object.entries(o.wanted).map(([id, w]) => [Number(id), w])), { whole: o.whole ?? true });
const best = (m: PriceModel) => m.totals.find((t) => t.best)?.store ?? null;
const shops = (m: PriceModel, item: number) => m.items.get(item)!.lines.map((l) => l.store).sort();

// c asks 6/7 of what a and b ask on average, and was not found to have product 4
const gap = [[at('a', 100), at('b', 110), at('c', 90)], [at('a', 200), at('b', 220), at('c', 180)], [at('a', 300), at('b', 330), at('c', 270)], [at('a', 400), at('b', 440)]];

describe('a guess in the model', () => {
  test('the shop without the product gets a line that says so; the product\'s best price stays a real one', () => {
    const four = model(gap).items.get(4)!;
    expect(four.lines.map((l) => [l.store, l.cents, l.estimated ?? false, l.quotes.length])).toEqual([['c', 360, true, 0], ['a', 400, false, 1], ['b', 440, false, 1]]);
    expect(four.lines[0]).toMatchObject({ state: 'single', offerApplied: false, chosen: { sourceId: 'estimate' } });
    expect(four.best).toMatchObject({ store: 'a', cents: 400 });
  });

  test('the totals, the best shop and the single-shop plan are one figure', () => {
    const m = model(gap);
    expect(m.totals).toEqual([
      { store: 'c', totalCents: 900, priced: 3, estimated: 1, missing: 0, best: true }, // 9,80 with product 4 at b's price
      { store: 'a', totalCents: 1000, priced: 4, estimated: 0, missing: 0, best: false },
      { store: 'b', totalCents: 1100, priced: 4, estimated: 0, missing: 0, best: false },
    ]);
    expect(m.plans.one_store).toMatchObject({ totalCents: 900, estimatedItems: 1, byStore: { c: [1, 2, 3, 4] } });
    expect(m.splitSavingCents).toBeNull();
    expect(defaultPlan(m, null)).toBe('one_store');
  });

  test('a shop with another product for it is not guessed for, and so has not the whole list', () => {
    const m = model([...gap.slice(0, 3), [...gap[3], other('c', 380)]]);
    expect(shops(m, 4)).toEqual(['a', 'b']);
    expect(m.totals.map((t) => [t.store, t.missing, t.best])).toEqual([['a', 0, true], ['b', 0, false], ['c', 1, false]]);
  });

  test('a price from the owner\'s receipts is a real one, and stands in only where the shop has no price of its own', () => {
    const paid = (store: string, cents: number) => at(store, cents, { kind: 'receipt', sourceId: 'receipts', fetchedAt: '2026-09-03' });
    const m = model([[...gap[0], paid('a', 95)], ...gap.slice(1, 3), [...gap[3], paid('c', 350)]]);
    expect(m.items.get(1)!.lines.find((l) => l.store === 'a')).toMatchObject({ cents: 100 });
    expect(m.items.get(4)!.lines.find((l) => l.store === 'c')).toMatchObject({ cents: 350, quotes: [{ kind: 'receipt' }] });
    expect(m.totals[0]).toEqual({ store: 'c', totalCents: 890, priced: 4, estimated: 0, missing: 0, best: true });
  });

  test('an offer of this week is in no guess', () => {
    const half = parseOffer('50% korting', null, null);
    // a sells product 4 at € 2,00 instead of € 4,00: the guess for c stays € 3,60
    expect(model([...gap.slice(0, 3), [at('a', 400, { offer: half }), at('b', 440)]]).items.get(4)!.lines.map((l) => [l.store, l.cents])).toEqual([['a', 200], ['c', 360], ['b', 440]]);
  });
});

describe('the best shop, by hand', () => {
  test('an offer that needs two packs counts from two packs on', () => {
    const tomatoes = [[at('a', 160), at('b', 169, { offer: parseOffer('2 voor € 3', null, null) })]];
    expect(best(model(tomatoes, { qty: [1] }))).toBe('a'); // 1,60 against 1,69
    expect(best(model(tomatoes, { qty: [2] }))).toBe('b'); // 3,20 against 3,00
    expect(best(model(tomatoes, { qty: [3] }))).toBe('b'); // 4,80 against 3,00 + 1,69
  });
  test('an offer that ends before the shopping day does not count', () => {
    const until = (day: string) => [[at('a', 160), at('b', 169, { offer: parseOffer('nu € 1,00', null, day) })]];
    expect(best(model(until('2026-10-05')))).toBe('b');
    expect(best(model(until('2026-10-04')))).toBe('a');
  });
  test('the quantities decide', () => {
    const rows = [[at('a', 100), at('b', 110)], [at('a', 120), at('b', 118)]];
    expect(best(model(rows))).toBe('a'); // 2,20 against 2,28
    expect(best(model(rows, { qty: [1, 10] }))).toBe('b'); // 13,00 against 12,90
  });
  test('a shop that lacks one dear product, seen as such: the cheap total is not the best', () => {
    const m = model([[at('a', 200), at('b', 180), at('c', 210)], [at('a', 150), at('b', 130), at('c', 160)], [at('a', 1000), other('b', 900), at('c', 1010)]]);
    expect([best(m), m.totals.map((t) => [t.store, t.totalCents, t.missing])]).toEqual(['a', [['a', 1350, 0], ['c', 1380, 0], ['b', 310, 1]]]);
  });
});

describe('packs of another size (P-16)', () => {
  const cheese = (aKg: number, bKg: number) => [[at('a', 249, { sizeNorm: aKg, unit: 'kg' }), at('b', 549, { sizeNorm: bKg, unit: 'kg' })], [at('a', 200), at('b', 210)]];

  test('200 g is not compared with 500 g: it is shown, and its shop has not the whole list', () => {
    const m = model(cheese(0.2, 0.5));
    expect(shops(m, 1)).toEqual(['b']);
    expect(m.items.get(1)!.alternatives.map((q) => [q.store, q.sizeNorm])).toEqual([['a', 0.2]]);
    expect(best(m)).toBeNull();
    expect(m.plans.one_store.byStore).toEqual({ b: [1, 2] });
  });
  test('half and twice the size are still compared', () => {
    expect(shops(model(cheese(0.25, 0.5)), 1)).toEqual(['a', 'b']);
    expect(shops(model(cheese(0.4, 0.5)), 1)).toEqual(['a', 'b']);
  });
  test('the size usually bought decides, else the one in the words on the list, else the middle one over all shops', () => {
    const cola = [[at('a', 89, { sizeNorm: 0.5, unit: 'l' }), at('b', 189, { sizeNorm: 1.5, unit: 'l' }), at('c', 95, { sizeNorm: 0.5, unit: 'l' })]];
    expect(shops(model(cola), 1)).toEqual(['a', 'c']);
    expect(shops(model(cola, { wanted: { 1: { name: 'Cola 1,5 L', unit: null, sizeNorm: null } } }), 1)).toEqual(['b']);
    expect(shops(model(cola, { wanted: { 1: { name: 'cola', unit: 'l', sizeNorm: 2 } } }), 1)).toEqual(['b']);
  });
  test('each shop is priced on its pack nearest to that size, not on the middle of its own packs', () => {
    const packs = (store: string, ...ps: [number, number][]) => ps.map(([sizeNorm, cents]) => at(store, cents, { sizeNorm, unit: 'kg' }));
    // the middle of all six is 500 g; a's own middle would be 1 kg
    const m = model([[...packs('a', [0.5, 500], [1, 900], [2, 1700]), ...packs('b', [0.2, 250], [0.4, 450], [0.5, 520])]]);
    expect(m.items.get(1)!.lines.map((l) => [l.store, l.cents])).toEqual([['a', 500], ['b', 520]]);
  });
  test('a pack in another unit is not compared either; one without a size still counts', () => {
    const m = model([[at('a', 25, { sizeNorm: 1, unit: 'pc' }), at('b', 169, { sizeNorm: 1, unit: 'kg' }), at('c', 179, { sizeNorm: 1, unit: 'kg' })]]);
    expect(shops(m, 1)).toEqual(['b', 'c']); // one banana is no kilo of them
    expect(shops(model([[at('a', 150), at('b', 169, { sizeNorm: 1, unit: 'kg' })]]), 1)).toEqual(['a', 'b']); // P-9
  });
});

describe('which plan the owner is offered first', () => {
  test('two shops only from € 2,00 on: with € 1,90 to save it is the single shop', () => {
    const rows = (b: number) => [[at('a', 300), at('b', 500)], [at('a', 500), at('b', b)]];
    const little = model(rows(310)), enough = model(rows(300));
    expect([little.splitSavingCents, worthSplitting(little), defaultPlan(little, null)]).toEqual([null, false, 'one_store']);
    expect([enough.splitSavingCents, worthSplitting(enough), defaultPlan(enough, null)]).toEqual([200, true, 'two_stores']);
    expect(defaultPlan(little, 'two_stores')).toBe('two_stores'); // what the owner chose stays
  });
  test('two shops when one has not everything', () => {
    const m = model([[at('a', 300), at('b', 500)], [at('a', 500)], [at('b', 300)]]);
    expect([m.splitSavingCents, defaultPlan(m, null)]).toEqual([null, 'two_stores']);
  });
  test('but not for a product that the second shop is only guessed to have', () => {
    // six products: one shop has five of them, two shops have all six, the sixth for certain or on a guess
    const plan = (notHere: number[], estimatedItems: number): Plan => ({ totalCents: 0, priced: 6, unpriced: 0, savingCents: null, byStore: {}, notHere, estimatedItems });
    const m = (guessed: number): PriceModel => ({ ...model([[at('a', 100)]]), plans: { one_store: plan([6], 0), two_stores: plan([], guessed), per_item: plan([], 0) } });
    expect([worthSplitting(m(0)), worthSplitting(m(1))]).toEqual([true, false]);
  });
  test('what a third stop saves leaves out what two shops have only a guess for', () => {
    // a and b ask 1,2 times the average, so both are guessed at € 1,20 for the product that c sells at € 1,00
    const m = model([[at('a', 100), at('b', 500), at('c', 500)], [at('a', 500), at('b', 100), at('c', 500)], [at('a', 300), at('b', 300), at('c', 200)], [at('a', 300), at('b', 300), at('c', 200)], [at('c', 100)]]);
    expect([m.plans.two_stores.totalCents, m.plans.two_stores.estimatedItems, m.plans.per_item.totalCents]).toEqual([920, 1, 700]);
    expect(thirdStopSaves(m)).toBe(200); // not 2,20
  });
});

describe('until the screens mark a guess (step 8)', () => {
  test('the model they read has none: no guessed line, no total, packs compared as before', () => {
    const now = buildPriceModel(gap.map((_, n) => ({ id: n + 1, qty: 1 })), new Map(gap.map((r, n) => [n + 1, r])), null, DAY);
    expect(shops(now, 4)).toEqual(['a', 'b']);
    expect([now.totals, now.splitSavingCents, now.plans.one_store.totalCents, now.plans.one_store.estimatedItems]).toEqual([[], null, 1000, 0]);
    expect(shops(model([[at('a', 249, { sizeNorm: 0.2, unit: 'kg' }), at('b', 549, { sizeNorm: 0.5, unit: 'kg' })]], { whole: false }), 1)).toEqual(['a', 'b']);
    // no shop complete: the lowest total, whatever it lacks
    expect(model([[at('a', 200), at('b', 210)], [at('b', 50)], [at('a', 1049)]], { whole: false }).plans.one_store.byStore).toEqual({ b: [1, 2] });
    for (const state of ['checking', 'prices', 'offline', 'plan']) {
      const demo = demoPriceModel(state)!;
      expect([...demo.items.values()].flatMap((i) => i.lines).some((l) => l.estimated)).toBe(false);
      expect(demo.totals).toEqual([]);
      expect(defaultPlan(demo, null)).toBe('two_stores');
    }
  });
});

// ---- from the phone's own copy of the prices ----------------------------------------------------------------------------

type Kept = [text: string, store: string, cents: number, kind: 'app' | 'file' | 'receipt', from: string];
const NOW = new Date('2026-10-05T20:00:00Z'); // 22:00 in Amsterdam
async function kept(rows: Kept[], o: { stores?: string[]; shoppingDay?: string } = {}) {
  const { db } = makeTestDb();
  const id = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: o.stores ?? ['ah', 'lidl'], shoppingDay: o.shoppingDay }, NOW);
  for (const text of new Set(rows.map((r) => r[0]))) await addItem(db, { listId: id, text, productId: null, origin: 'typed' }, NOW);
  await saveQuotes(db, rows.map(([text, storeKey, priceCents, kind, fetchedAt]) => ({ queryNorm: itemNorm(text), storeKey, sourceId: kind === 'receipt' ? 'receipts' : kind === 'file' ? 'checkjebon' : storeKey, kind, title: text, sizeNorm: null, unit: null, priceCents, unitPriceCents: null, offerJson: null, url: null, fetchedAt, cachedAt: NOW.toISOString() })));
  const read = async (when: string, over: { whole?: boolean; skipped?: number } = { whole: true }) => (await listPriceModel(db, (await getList(db, id))!, new Date(when), async () => null, over)).model!;
  return { db, id, read };
}
const TODAY = '2026-10-05T19:00:00.000Z';

describe('an old price that drops out overnight', () => {
  test.each([
    ['a receipt of 90 days ago', 'lidl', 'receipt', '2026-07-07'],
    ['a price file of 14 days ago', 'jumbo', 'file', '2026-09-21T06:00:00.000Z'],
  ] as const)('%s counts until midnight; then the shop has no longer the whole list', async (_name, shop, kind, from) => {
    const { read } = await kept([['melk', 'ah', 100, 'app', TODAY], ['melk', shop, 90, kind, from], ['brood', 'ah', 200, 'app', TODAY], ['brood', shop, 180, 'app', TODAY]], { stores: ['ah', shop] });
    const evening = await read('2026-10-05T21:59:00Z'), night = await read('2026-10-05T22:01:00Z');
    expect(evening.totals.map((t) => [t.store, t.totalCents, t.missing, t.best])).toEqual([[shop, 270, 0, true], ['ah', 300, 0, false]]);
    expect(night.totals.map((t) => [t.store, t.totalCents, t.missing, t.best])).toEqual([['ah', 300, 0, false], [shop, 180, 1, false]]);
    expect((await read('2026-10-05T22:01:00Z', {})).items.size).toBe(2); // what the screens read today is as it was
  });
  test('when nothing is left there is no model', async () => {
    const { db, id } = await kept([['melk', 'lidl', 90, 'receipt', '2026-07-07']]);
    const list = (await getList(db, id))!;
    expect((await listPriceModel(db, list, new Date('2026-10-05T22:01:00Z'), async () => null, { whole: true })).model).toBeNull();
  });
});

test('a check that left products out names no best shop and no saving', async () => {
  const { read } = await kept([['melk', 'ah', 300, 'app', TODAY], ['melk', 'lidl', 500, 'app', TODAY], ['brood', 'ah', 500, 'app', TODAY], ['brood', 'lidl', 280, 'app', TODAY]]);
  const all = await read(NOW.toISOString()), some = await read(NOW.toISOString(), { whole: true, skipped: 1 });
  expect([best(all), all.splitSavingCents]).toEqual(['lidl', 200]); // 7,80 against 8,00; both shops 5,80
  expect([best(some), some.splitSavingCents, some.totals.map((t) => t.totalCents)]).toEqual([null, null, [780, 800]]);
});

test('a chosen plan keeps where each price came from and its day, a guess as such; "Back to prices" forgets them', async () => {
  const { db, id, read } = await kept([
    ['melk', 'ah', 100, 'app', TODAY], ['melk', 'lidl', 60, 'receipt', '2026-09-03'], ['brood', 'ah', 200, 'app', TODAY], ['brood', 'lidl', 150, 'receipt', '2026-09-20'],
    ['kaas', 'ah', 300, 'app', TODAY], ['kaas', 'lidl', 250, 'app', TODAY], ['ei', 'ah', 400, 'app', TODAY],
  ]);
  const m = await read(NOW.toISOString());
  expect(m.plans.one_store).toMatchObject({ totalCents: 760, estimatedItems: 1 }); // the eggs at 0,75 of € 4,00
  await choosePlan(db, id, 'one_store', m, NOW);
  const planned = async () => (await loadListDetail(db, id))!.items.map((i) => [i.text, i.plannedStore, i.plannedCents, i.plannedSource, i.plannedDay]);
  expect(await planned()).toEqual([
    ['melk', 'lidl', 60, 'receipts', '2026-09-03'], ['brood', 'lidl', 150, 'receipts', '2026-09-20'], ['kaas', 'lidl', 250, 'lidl', '2026-10-05'], ['ei', 'lidl', 300, 'estimate', '2026-10-05'],
  ]);
  await clearPlan(db, id, NOW);
  expect(await planned()).toEqual(['melk', 'brood', 'kaas', 'ei'].map((t) => [t, null, null, null, null]));
  expect((await db.select().from(settings)).filter((r) => r.key.startsWith('list.'))).toEqual([]);
  expect((await listItems(db, id)).every((i) => i.plannedStore == null)).toBe(true);
});

test('a plan that was chosen before Kompas kept the day says that the day is not known', async () => {
  const { db, id, read } = await kept([['melk', 'ah', 100, 'app', TODAY]]);
  await choosePlan(db, id, 'one_store', await read(NOW.toISOString()), NOW);
  await db.delete(settings).where(like(settings.key, 'list.planned.%'));
  expect((await loadListDetail(db, id))!.items.map((i) => [i.plannedCents, i.plannedDay])).toEqual([[100, null]]);
});
