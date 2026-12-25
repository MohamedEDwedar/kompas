import { like } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { upsertProduct } from '@/data/repos/products';
import { addItem, createList, getList, listItems, saveQuotes, saveVerdicts, setWordLink, type Outcome } from '@/data/repos/shopping';
import { settings, subcategories } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { parseOffer } from '@/engine/offers';
import type { Plan } from '@/engine/plans';
import type { Quote } from '@/engine/priceTypes';
import { fakeQuote } from '@/integrations/prices/testing';
import { itemNorm } from '@/normalise/item';
import { loadListDetail } from '../detail';
import type { Judged, Wanted } from '../equivalence';
import { EQUIVALENCE_VERSION } from '../shoppingQuestions';
import { wantedSize } from '../packs';
import { defaultPlan, worthSplitting } from '../planChoice';
import { offerChip } from '../priceText';
import { buildPriceModel, cachedListQuotes, choosePlan, clearPlan, listPriceModel, type PriceModel } from '../prices';

// Clarity C11 step 4: a whole list from the quotes the shops gave. Hand-worked, in cents; a, b and c are shops.
const DAY = '2026-10-05';
const at = (store: string, priceCents: number, over: Partial<Quote> = {}): Judged => ({ quote: fakeQuote(store, 'x', { priceCents, sizeNorm: 1, unit: 'pc', ...over }), verdict: 'use', yes: null });
/** A product whose size nobody can read. */
const sizeless = (store: string, priceCents: number): Judged => at(store, priceCents, { sizeNorm: null, unit: null });
/** Perhaps the product: shown, not counted, and a doubt (S-49). */
const perhaps = (store: string, priceCents: number): Judged => ({ ...at(store, priceCents), verdict: 'alternative', yes: 0.7 });
/** Another product: it says nothing. */
const dropped = (j: Judged): Judged => ({ ...j, verdict: 'drop', unjudged: undefined });
/** A product nobody has judged yet. */
const unjudged = (store: string, priceCents: number, over: Partial<Quote> = {}): Judged => ({ ...at(store, priceCents, over), verdict: 'alternative', unjudged: true });
type Options = { qty?: number[]; unit?: Quote['unit'][]; usual?: string; wanted?: Record<number, Wanted>; complete?: boolean; blocked?: Record<number, string[]> };
/** One row per product. */
const model = (rows: Judged[][], o: Options = {}): PriceModel =>
  buildPriceModel(rows.map((_, n) => ({ id: n + 1, qty: o.qty?.[n] ?? 1, unit: o.unit?.[n] ?? null })), new Map(rows.map((r, n) => [n + 1, r])), o.usual ?? null, DAY, o.wanted && new Map(Object.entries(o.wanted).map(([id, w]) => [Number(id), w])),
    { complete: o.complete, blocked: new Map(Object.entries(o.blocked ?? {}).map(([id, s]) => [Number(id), new Set(s)])) });
/** What each shop's line for an item says it costs. */
const costs = (m: PriceModel, item = 1) => Object.fromEntries(m.items.get(item)!.lines.map((l) => [l.store, l.cents]));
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
    expect(m.cheaper.split).toBe(false);
    expect(defaultPlan(m, null)).toBe('one_store'); // the best shop, though a does have product 4 and c only on a guess (S-26)
  });

  test('a shop that perhaps has the product is not guessed for, and so has not the whole list', () => {
    const m = (cents: number) => model([...gap.slice(0, 3), [...gap[3], perhaps('c', cents)]]);
    expect(shops(m(500), 4)).toEqual(['a', 'b']);
    expect(m(500).totals.map((t) => [t.store, t.missing, t.best])).toEqual([['a', 0, true], ['b', 0, false], ['c', 1, false]]);
    expect(best(m(380))).toBeNull(); // if that is the product, c asks 9,20 (S-49)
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
    const m = model([[at('a', 200), at('b', 180), at('c', 210)], [at('a', 150), at('b', 130), at('c', 160)], [at('a', 1000), perhaps('b', 1100), at('c', 1010)]]);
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
    expect(shops(model([[sizeless('a', 150), at('b', 169, { sizeNorm: 1, unit: 'kg' })]]), 1)).toEqual(['a', 'b']); // P-9
  });
});

describe('at the shelf in whole packs, and per litre or kilo: a shop is the best only when it is so in both ways (S-18)', () => {
  const kg = (store: string, cents: number, size: number, text?: string) => at(store, cents, { sizeNorm: size, unit: 'kg', ...(text ? { offer: parseOffer(text, null, null) } : {}) });
  const l = (store: string, cents: number, size: number) => at(store, cents, { sizeNorm: size, unit: 'l' });

  test('a litre of milk: 2 l for 1,99 is cheaper per litre, 1 l for 1,09 at the till', () => {
    const m = model([[l('a', 199, 2), l('b', 109, 1)]], { unit: ['l'] });
    expect([costs(m), best(m), m.totals.map((t) => t.totalCents)]).toEqual([{ a: 199, b: 109 }, null, [109, 199]]);
  });
  test('a kilo of mince: three packs of 400 g or two of 500 g', () => {
    const m = model([[kg('a', 349, 0.4), kg('b', 449, 0.5)]], { unit: ['kg'] });
    expect([costs(m), best(m)]).toEqual([{ a: 1047, b: 898 }, null]);
    expect(best(model([[kg('a', 349, 0.5), kg('b', 449, 0.5)]], { unit: ['kg'] }))).toBe('a');
  });
  test('an offer counts on the packs that are bought, and per kilo on what is in them', () => {
    const m = model([[kg('a', 349, 0.4, '3 voor 9,00'), kg('b', 449, 0.5)]], { unit: ['kg'] });
    expect([costs(m), best(m)]).toEqual([{ a: 900, b: 898 }, null]); // 1,2 kg for 9,00 is 7,50 a kilo
    expect(best(model([[kg('a', 349, 0.4, '3 voor 8,90'), kg('b', 449, 0.5)]], { unit: ['kg'] }))).toBe('a');
  });
  test('loose goods are shown by weight; whether they are a pack of 1 kg cannot be told, so that has to confirm the best', () => {
    const bananas = model([[kg('a', 179, 1), kg('b', 169, 1)]], { unit: ['kg'], qty: [1.5] });
    expect([costs(bananas), best(bananas)]).toEqual([{ a: 269, b: 254 }, 'b']);
    // half a kilo: 0,80 by weight, 1,60 if it is a pack; b has a bag of 500 g
    const half = model([[kg('a', 160, 1), kg('b', 90, 0.5)]], { unit: ['kg'], qty: [0.5] });
    expect([costs(half), best(half)]).toEqual([{ a: 80, b: 90 }, null]);
  });
  test('litres are always whole packs', () => {
    expect(costs(model([[l('a', 100, 1), l('b', 210, 1.5)]], { unit: ['l'], qty: [1.5] }))).toEqual({ a: 200, b: 210 });
  });
  test('250 g for 2,49 beats 500 g for 4,49 on the shelf and is dearer per kilo: neither; 400 g for 2,99 beats it both ways', () => {
    const rest = [at('a', 200), at('b', 200)];
    const m = model([[kg('a', 249, 0.25), kg('b', 449, 0.5)], rest]);
    expect([costs(m), best(m), m.totals.map((t) => [t.store, t.totalCents])]).toEqual([{ a: 249, b: 449 }, null, [['a', 449], ['b', 649]]]);
    expect(best(model([[kg('a', 299, 0.4), kg('b', 449, 0.5)], rest]))).toBe('a');
  });
  test('a saving that is only a smaller pack is not named', () => {
    const rows = (b: number) => [[at('a', 300), at('b', 900)], [kg('a', 549, 0.5), kg('b', 249, b)]];
    expect(model(rows(0.5)).cheaper.split).toBe(true); // 3,00
    expect(model(rows(0.25)).cheaper.split).toBe(false); // 5,49 against 4,98 for as much
  });
  test('a product without a size counts per unit between half and twice its price (S-35): it confirms nothing, unless that makes no difference', () => {
    expect(best(model([[sizeless('a', 150), kg('b', 169, 1)]]))).toBeNull(); // perhaps 1,50 for 500 g
    expect(best(model([[kg('a', 140, 1), sizeless('b', 169)]]))).toBeNull(); // perhaps 1,69 for 2 kg
    expect(best(model([[kg('a', 169, 1), sizeless('b', 150)], [at('a', 100), at('b', 400)]]))).toBe('a'); // 2,69 against 4,75 at the least
    // a loaf of 1,50 does not forbid a best that rests on ten euros
    expect(best(model([[sizeless('a', 150), kg('b', 179, 0.8)], [at('a', 3000), at('b', 4000)]]))).toBe('a');
    expect(best(model([[sizeless('a', 150), kg('b', 179, 0.8)], [at('a', 3000), at('b', 3100)]]))).toBeNull();
  });
  test('toilet paper: 8 rolls for 3,99 and 16 for 6,49; without a size at any shop it is as uncertain', () => {
    const rest = [at('a', 1000), at('b', 1000)];
    const rolls = model([[at('a', 399, { sizeNorm: 8 }), at('b', 649, { sizeNorm: 16 })], rest]);
    expect([best(rolls), rolls.totals.map((t) => [t.store, t.totalCents])]).toEqual([null, [['a', 1399], ['b', 1649]]]);
    expect(best(model([[sizeless('a', 399), sizeless('b', 649)], rest]))).toBeNull();
    expect(best(model([[at('a', 399, { sizeNorm: 8 }), at('b', 649, { sizeNorm: 8 })], rest]))).toBe('a');
  });
  test('a loaf "per stuk" beside 800 g is a loaf (S-32); one banana beside a kilo is not a kilo', () => {
    const loaf = (cents: number) => model([[at('a', cents), kg('b', 189, 0.8)], [at('a', 3771), at('b', 3600)]]);
    const m = loaf(229);
    expect([costs(m), m.totals.map((t) => [t.store, t.totalCents, t.missing]), best(m)]).toEqual([{ a: 229, b: 189 }, [['b', 3789, 0], ['a', 4000, 0]], 'b']); // even if a's loaf is twice as big
    expect(m.plans.one_store.byStore).toEqual({ b: [1, 2] });
    for (const cents of [94, 379]) expect(costs(loaf(cents))).toEqual({ b: 189 }); // under half, over twice
    expect([costs(loaf(95)), costs(loaf(378))]).toEqual([{ a: 95, b: 189 }, { a: 378, b: 189 }]);
    // whichever unit has more products: three loaves and one bread by weight
    expect(costs(model([[at('a', 229), at('a', 259), at('a', 269), kg('b', 189, 0.8)]]))).toEqual({ a: 229, b: 189 });
    // the usual size is one loaf
    expect(costs(model([[at('a', 229), kg('b', 189, 0.8)]], { wanted: { 1: { name: 'brood', unit: 'pc', sizeNorm: 1 } } }))).toEqual({ a: 229, b: 189 });
  });
  test.each([
    ['six beers, "5+1 gratis" at b', 120, 135, '5+1 gratis', 6, { a: 720, b: 675 }, 'b'],
    ['five of them', 120, 135, '5+1 gratis', 5, { a: 600, b: 675 }, 'a'],
    ['three packs of coffee, the second at half price at b', 500, 599, '2e halve prijs', 3, { a: 1500, b: 1498 }, 'b'],
  ] as const)('%s', (_what, a, b, text, qty, want, shop) => {
    const m = model([[at('a', a), at('b', b, { offer: parseOffer(text, null, null) })]], { qty: [qty] });
    expect([costs(m), best(m)]).toEqual([want, shop]);
  });
});

describe('what Kompas does not know keeps a shop from being the best', () => {
  test('a coffee that was not found at b, guessed from one other price, does not make b the best (S-19)', () => {
    const m = model([[at('a', 100), at('b', 99)], [at('a', 200), at('b', 200)], [at('a', 300), at('b', 300)], [at('a', 1000)]]);
    expect([best(m), m.totals.map((t) => t.store)]).toEqual([null, ['a', 'b']]); // 15,99 against 16,00, but the coffee can be 14,00 there
  });
  test('what the single shop saves on the usual one, less what its guess can cost (S-20)', () => {
    const three = [at('a', 400), at('b', 300), at('c', 450)];
    const m = model([three, three, three, [at('a', 200), at('c', 450)]], { usual: 'a' });
    expect(m.plans.one_store).toMatchObject({ totalCents: 1129, byStore: { b: [1, 2, 3, 4] } });
    expect(m.cheaper.plans.one_store).toBe(false); // 3,00 on what is known, and the guess can cost 2,50 of that
    expect(model([three, three, three], { usual: 'a' }).cheaper.plans.one_store).toBe(true);
  });
  test('the cheapest milk of a rival was not judged yet: no best, nor when it is perhaps the product (S-49); judged to be another product it says nothing (S-22)', () => {
    const milk = (fourth: Judged) => [[at('a', 159), at('a', 129), at('a', 179), fourth, at('b', 115)], [at('a', 2000), at('b', 2000)]];
    const m = model(milk(unjudged('a', 95)));
    expect([best(m), m.totals.map((t) => [t.store, t.totalCents])]).toEqual([null, [['b', 2115], ['a', 2129]]]);
    expect(best(model(milk(perhaps('a', 95))))).toBeNull();
    expect(best(model(milk(perhaps('a', 120))))).toBe('b');
    expect(best(model(milk(dropped(unjudged('a', 95)))))).toBe('b');
    expect(best(model(milk(unjudged('a', 120))))).toBe('b'); // 21,20 is still dearer
    expect(best(model(milk(unjudged('b', 95))))).toBe('b'); // its own can only make it cheaper
  });
  test('a shop of which no milk was judged yet may have the whole list, and be cheaper: no best; judged to be other milks it lacks one', () => {
    const milks = (third: Judged) => [[at('a', 129), at('b', 139), third], [at('a', 2000), at('b', 2000), at('c', 1500)]];
    const m = model(milks(unjudged('c', 95)));
    expect([best(m), m.totals.map((t) => [t.store, t.missing])]).toEqual([null, [['a', 0], ['b', 0], ['c', 1]]]);
    expect(best(model(milks(perhaps('c', 95))))).toBeNull();
    expect(best(model(milks(dropped(unjudged('c', 95)))))).toBe('a');
    expect(best(model(milks(unjudged('c', 700))))).toBe('a'); // 22,00 would be dearer
  });
  test('nor does it matter that the others sell it by the piece and that shop by weight (S-32)', () => {
    const bread = (third: Judged) => [[at('a', 229), at('c', 239), third], [at('a', 2000), at('b', 1500), at('c', 2100)]];
    const loaf = { sizeNorm: 0.8, unit: 'kg' as const };
    expect(best(model(bread(unjudged('b', 150, loaf))))).toBeNull(); // b has bread too, and 16,50 is less than 22,29
    expect(best(model(bread({ ...unjudged('b', 150, loaf), unjudged: undefined })))).toBeNull(); // perhaps bread
    expect(best(model(bread(dropped(unjudged('b', 150, loaf)))))).toBe('a'); // judged to be another product
  });
  test('nor one of a size that is not compared', () => {
    const milk = (size: number) => [[at('a', 129, { sizeNorm: 1, unit: 'l' }), unjudged('a', 45, { sizeNorm: size, unit: 'l' }), at('b', 115, { sizeNorm: 1, unit: 'l' })]];
    expect([best(model(milk(0.25))), best(model(milk(0.5)))]).toEqual(['b', null]); // 0,90 a litre
  });
  test('nor one that is only a smaller pack (S-36): b would never be priced on it', () => {
    const cheese = (size: number, cents: number) => [[at('a', 429, { sizeNorm: 0.5, unit: 'kg' }), at('b', 449, { sizeNorm: 0.5, unit: 'kg' }), unjudged('b', cents, { sizeNorm: size, unit: 'kg' })], [at('a', 2000), at('b', 2050)]];
    expect(best(model(cheese(0.25, 249)))).toBe('a'); // 4,98 for as much
    expect(best(model(cheese(0.4, 299)))).toBeNull(); // 3,74 for as much
  });
  test('what a plan saves on the usual shop is counted from the least that shop can ask (S-34)', () => {
    const coffee = (own: Judged[]) => model([[at('a', 799), ...own, at('b', 549)], [at('a', 1000), at('b', 1000)]], { usual: 'a' }).cheaper.plans.one_store;
    expect(coffee([])).toBe(true); // 2,50
    expect([499, 740, 760].map((own) => coffee([unjudged('a', own)]))).toEqual([false, false, true]); // its own brand can be the coffee: 0,50 dearer, 1,91 and 2,11 cheaper
    const lacks = (b: number) => model([[unjudged('a', 499), at('b', 549), at('c', 600)], [at('a', 1000), at('b', b), at('c', 950)]], { usual: 'a' }).cheaper.plans.one_store;
    expect([lacks(740), lacks(760)]).toEqual([true, false]); // 2,60 and 2,40, less 0,50
  });
  test('and it has to be saved per kilo too (S-25)', () => {
    const cheese = (size: number) => [[at('a', 449, { sizeNorm: 0.5, unit: 'kg' }), at('b', 249, { sizeNorm: size, unit: 'kg' })], [at('a', 1000), at('b', 1000)]];
    expect([0.5, 0.25].map((size) => model(cheese(size), { usual: 'a' }).cheaper.plans.one_store)).toEqual([true, false]); // 2,00; 0,49 dearer for as much
  });
  test('a check with an open question names neither, and guesses nothing that was not asked (S-21)', () => {
    const rows = [[at('a', 300), at('b', 500)], [at('a', 500), at('b', 280)]];
    const open = model(rows, { complete: false });
    expect([best(model(rows)), model(rows).cheaper.split]).toEqual(['b', true]);
    expect([best(open), open.cheaper.split, open.totals.map((t) => t.totalCents)]).toEqual([null, false, [780, 800]]);
    expect(shops(model(gap, { complete: false, blocked: { 4: ['c'] } }), 4)).toEqual(['a', 'b']);
  });
});

describe('the pack a shop is priced on (S-39)', () => {
  const kg = (store: string, cents: number, size: number, over: Partial<Quote> = {}) => at(store, cents, { sizeNorm: size, unit: 'kg', ...over });
  const cheese = (...more: Judged[]) => [[kg('a', 400, 0.5), kg('b', 449, 0.5), ...more]];
  /** The owner's own size: the usual one, or the one in the words on the list. */
  const usual = (sizeNorm: number, unit: 'kg' | 'l' = 'kg'): Options => ({ wanted: { 1: { name: 'x', unit, sizeNorm } } });
  const choices: Options[] = [usual(0.5), { wanted: { 1: { name: 'Kaas 500 g', unit: null, sizeNorm: null } } }];
  test('is its own right pack that is cheaper at the till and for as much, in the line, the total and the plan', () => {
    const m = model(cheese(kg('b', 350, 0.45))); // 3,89 for as much
    expect([costs(m), best(m), m.totals.map((t) => [t.store, t.totalCents]), m.plans.one_store.totalCents]).toEqual([{ a: 400, b: 350 }, 'b', [['b', 350], ['a', 400]], 350]);
    const one = m.items.get(1)!;
    expect([one.best, one.alternatives.map((q) => [q.store, q.sizeNorm])]).toEqual([expect.objectContaining({ store: 'b', chosen: expect.objectContaining({ sizeNorm: 0.45 }) }), [['b', 0.5]]]);
    // of several the one that costs least for as much: for 500 g they are 3,89, 3,75 and 4,17
    expect(costs(model(cheese(kg('b', 350, 0.45), kg('b', 300, 0.4), kg('b', 250, 0.3))))).toEqual({ a: 400, b: 300 });
  });
  test.each([
    ['only smaller: 4,98 for as much', kg('b', 249, 0.25), 'a'],
    ['too small to be compared', kg('b', 80, 0.2), 'a'],
    ['not judged', { ...kg('b', 350, 0.45), verdict: 'alternative', unjudged: true }, null],
    ['perhaps the product (S-49)', { ...kg('b', 350, 0.45), verdict: 'alternative' }, null],
    ['another product', dropped(kg('b', 350, 0.45)), 'a'],
    ['of a size nobody knows', sizeless('b', 150), null],
  ] as [string, Judged, string | null][])('a pack that is %s changes no amount', (_what, pack, shop) => {
    const m = model(cheese(pack));
    expect([costs(m), best(m)]).toEqual([{ a: 400, b: 449 }, shop]);
  });
  test('an offer counts for the quantity on the list', () => {
    const milk = [[at('a', 129, { unit: 'l' }), at('a', 139, { unit: 'l', offer: parseOffer('1+1 gratis', null, null) })]];
    expect([costs(model(milk)), costs(model(milk, { qty: [2] }))]).toEqual([{ a: 129 }, { a: 139 }]);
  });
  test('the usual size and the size in the words on the list keep the size: only packs of that size compete', () => {
    const rows = cheese(kg('b', 350, 0.45), kg('b', 479, 0.5, { offer: parseOffer('10% korting', null, null) }));
    expect(costs(model(rows))).toEqual({ a: 400, b: 350 });
    for (const o of choices) expect([costs(model(rows, o)), best(model(rows, o))]).toEqual([{ a: 400, b: 431 }, 'a']);
  });
  // The list answers "where is what I buy cheapest". Beside 500 g for 4,00 at a and for 4,49 at b, b has:
  test.each([
    ['450 g for 3,50, the right product: its price without a choice (S-39)', kg('b', 350, 0.45), 'b', 'a'],
    ['450 g for 3,50 that nobody judged', { ...kg('b', 350, 0.45), verdict: 'alternative', unjudged: true }, null, 'a'],
    ['450 g for 3,50 that only the price file has', kg('b', 350, 0.45, { kind: 'file', sourceId: 'checkjebon', title: 'y' }), null, 'a'],
    ['500 g for 3,50 that nobody judged', { ...kg('b', 350, 0.5), verdict: 'alternative', unjudged: true }, null, null],
    ['500 g for 3,50 that only the price file has', kg('b', 350, 0.5, { kind: 'file', sourceId: 'checkjebon', title: 'y' }), null, null],
    ['a pack for 3,50 of a size nobody knows', sizeless('b', 350), null, null],
  ] as [string, Judged, string | null, string | null][])('where the owner\'s choice fixes the size, another size is no doubt (S-42): %s', (_what, pack, without, withChoice) => {
    expect([best(model(cheese(pack))), ...choices.map((o) => best(model(cheese(pack), o)))]).toEqual([without, withChoice, withChoice]);
  });
  test('a shop that has not the usual size has nothing to keep (S-43): its cheaper pack is the price, and one that nobody judged a doubt', () => {
    const b = (cents: number, size: number, judged = false) => { const m = model([[kg('a', 400, 0.5), kg('b', 420, 0.45), { ...kg('b', cents, size), ...(judged ? {} : { verdict: 'alternative' as const, unjudged: true as const }) }]], choices[0]); return [costs(m).b, best(m)]; };
    expect([b(390, 0.5), b(300, 0.4), b(300, 0.4, true)]).toEqual([[420, null], [420, null], [300, 'b']]);
  });
  test('packs within 5 % of the size are one size: "ca. 498 g" and "ca. 490 g"; at 6 % the shop has not the owner\'s size', () => {
    const b = (size: number) => { const m = model([[kg('a', 400, 0.5), kg('b', 449, size), kg('b', 300, 0.4)]], choices[0]); return [costs(m).b, best(m)]; };
    expect([b(0.475), b(0.525), b(0.47)]).toEqual([[449, 'a'], [449, 'a'], [300, 'b']]);
  });
  // The review of S-39 and S-42 (25 Dec 2026): the shop that is cheapest at the till and for as much, over all its right packs.
  test.each([
    ['1. a kilo of mince: 500 g for 4,25; 500 g for 4,49 and 1 kg for 7,99', [[kg('a', 425, 0.5), kg('b', 449, 0.5), kg('b', 799, 1)]], { unit: ['kg'], ...usual(0.5) }, 'b', { a: 850, b: 799 }],
    ['2. two litres of milk', [[at('a', 110, { unit: 'l' }), at('b', 119, { unit: 'l' }), at('b', 179, { unit: 'l', sizeNorm: 2 })]], { unit: ['l'], qty: [2], ...usual(1, 'l') }, 'b', { a: 220, b: 179 }],
    ['3. a kilo of salmon, and something that is cheap at b', [[kg('a', 850, 0.5), kg('b', 975, 0.5), kg('b', 1600, 1)], [at('a', 500), at('b', 200)]], { unit: ['kg'], ...usual(0.5) }, 'b', { a: 1700, b: 1600 }],
    ['4. usually 800 g, which neither shop has', [[kg('a', 340, 0.5), kg('b', 700, 1), kg('b', 330, 0.5)]], usual(0.8), 'b', { a: 340, b: 330 }],
    ['5. usually 1 kg, which neither shop has', [[kg('a', 950, 0.8), kg('b', 980, 0.8), kg('b', 699, 0.6)]], usual(1), 'b', { a: 950, b: 699 }],
    ['6. sizes a few grams apart', [[kg('a', 599, 0.5), kg('b', 649, 0.498), kg('b', 549, 0.49)]], usual(0.5), 'b', { a: 599, b: 549 }],
    ['7. a product chosen by hand chooses no size', [[kg('a', 400, 0.5), kg('b', 449, 0.5), kg('b', 350, 0.45)]], {}, 'b', { a: 400, b: 350 }],
    ['8. the mince without a usual size', [[kg('a', 425, 0.5), kg('b', 449, 0.5), kg('b', 799, 1)]], { unit: ['kg'] }, 'b', { a: 850, b: 799 }],
    ['9. two packs of coffee, the second at half price at b', [[kg('a', 550, 0.5), kg('b', 699, 0.5, { offer: parseOffer('2e halve prijs', null, null) })]], { qty: [2], ...usual(0.5) }, 'b', { a: 1100, b: 1049 }],
    ['10. "Kaas 500 g" on the list', [[kg('a', 400, 0.5), kg('b', 479, 0.5, { offer: parseOffer('10% korting', null, null) }), kg('b', 350, 0.45)]], choices[1], 'a', { a: 400, b: 431 }],
    ['11. a loaf "per stuk": nobody knows what it weighs', [[at('a', 199), kg('b', 189, 0.8), kg('b', 105, 0.4)]], {}, null, { a: 199, b: 189 }],
    ['12. a right pack without a size', [[kg('a', 400, 0.5), kg('b', 449, 0.5), sizeless('b', 350)]], usual(0.5), null, { a: 400, b: 449 }],
    ['13. another size that only the price file has', cheese(kg('b', 350, 0.45, { kind: 'file', sourceId: 'checkjebon', title: 'y' })), usual(0.5), 'a', { a: 400, b: 449 }],
    ['14. the usual size that only the price file has', cheese(kg('b', 350, 0.5, { kind: 'file', sourceId: 'checkjebon', title: 'y' })), usual(0.5), null, { a: 400, b: 449 }],
    ['15. a has only 450 g: cheaper at the till, dearer for as much', [[kg('a', 390, 0.45), kg('b', 420, 0.5)]], usual(0.5), null, { a: 390, b: 420 }],
  ] as [string, Judged[][], Options, string | null, Record<string, number>][])('the review\'s list %s', (_what, rows, o, shop, prices) => {
    const m = model(rows, o);
    expect([best(m), costs(m)]).toEqual([shop, prices]);
  });
  test('lists 1, 3 and 4 name no saving either', () => {
    const mince = model([[kg('a', 425, 0.5), kg('b', 449, 0.5), kg('b', 799, 1)]], { unit: ['kg'], ...usual(0.5), usual: 'b' });
    const salmon = model([[kg('a', 850, 0.5), kg('b', 975, 0.5), kg('b', 1600, 1)], [at('a', 500), at('b', 200)]], { unit: ['kg'], ...usual(0.5) });
    const none = model([[kg('a', 340, 0.5), kg('b', 700, 1), kg('b', 330, 0.5)]], { ...usual(0.8), usual: 'b' });
    expect([mince.cheaper.plans.one_store, salmon.cheaper.split, salmon.plans.one_store.totalCents, none.cheaper.plans.one_store]).toEqual([false, false, 1800, false]);
  });
  test('the price file confirms or contradicts a price only with the same pack', () => {
    const state = (cents: number, size: number) => { const l = model([[kg('a', 449, 0.5), kg('a', cents, size, { kind: 'file', sourceId: 'checkjebon', title: 'y' })]], choices[0]).items.get(1)!.lines[0]; return [l.state, l.quotes.length]; };
    expect([state(449, 0.45), state(399, 0.45), state(449, 0.49), state(399, 0.5)]).toEqual([['single', 1], ['single', 1], ['confirmed', 2], ['differs', 2]]);
  });
  test('"Cola 6 x 330 ml" on the list is six cans', () => {
    const cola = (store: string, cents: number, size: number) => at(store, cents, { sizeNorm: size, unit: 'l' });
    const m = model([[cola('a', 449, 1.98), cola('b', 399, 1.98), cola('b', 99, 0.33)]], { wanted: { 1: { name: 'Cola 6 x 330 ml', unit: null, sizeNorm: null } } });
    expect([best(m), costs(m)]).toEqual(['b', { a: 449, b: 399 }]);
    const size = (name: string) => wantedSize({ name, unit: null, sizeNorm: null });
    expect([size('Bier 24x0,3 L'), size('Fotolijst 10 x 15 cm 200 g'), size('2 x kaas 500 g'), size('cola')]).toEqual([{ unit: 'l', sizeNorm: 7.2 }, { unit: 'kg', sizeNorm: 0.2 }, { unit: 'kg', sizeNorm: 0.5 }, null]);
  });
  test('for an item in kilos a product without a size is as many packs as it takes of the usual one, and that is not known', () => {
    const crisps = (b: Judged, ...more: Judged[]) => model([[kg('a', 1590, 0.2), b, ...more]], { unit: ['kg'], qty: [0.6], usual: 'a', ...usual(0.2) });
    // three bags: 47,70 at a, 44,70 at b, where it can also be two or six
    for (const b of [sizeless('b', 1490), at('b', 1490)]) { const m = crisps(b); expect([costs(m), best(m), m.cheaper.plans.one_store]).toEqual([{ a: 4770, b: 4470 }, null, false]); }
    const own = crisps(kg('b', 1490, 0.2));
    expect([best(own), own.cheaper.plans.one_store]).toEqual(['b', true]);
    // b's own bag of 200 g for 17,00, and one for 20,00 that can hold 400 g: then two are enough
    expect(best(crisps(kg('b', 1700, 0.2), sizeless('b', 2000)))).toBeNull();
    // 1,1 kg of cheese: a wheel of 2 kg can be cheaper for as much than the kilo pack, though two of 1 kg would not be
    const cheeses = (...b: Judged[]) => best(model([[kg('a', 900, 1), kg('b', 1000, 1), ...b]], { unit: ['kg'], qty: [1.1], ...usual(1) }));
    expect([cheeses(), cheeses(sizeless('b', 1150))]).toEqual(['a', null]);
  });
  test('an item in litres asks for a quantity: every size of pack can give it (S-50); one pack of about the usual size cannot', () => {
    const beer = (o: Options) => model([[at('a', 2030, { sizeNorm: 7.2, unit: 'l' }), at('a', 299, { sizeNorm: 1.8, unit: 'l' }), at('b', 1300, { sizeNorm: 7.2, unit: 'l' })]], { ...usual(7.2, 'l'), ...o });
    expect([costs(beer({ unit: ['l'], qty: [14.4] })), best(beer({ unit: ['l'], qty: [14.4] }))]).toEqual([{ a: 2392, b: 2600 }, 'a']);
    expect([costs(beer({ qty: [2] })), best(beer({ qty: [2] }))]).toEqual([{ a: 4060, b: 2600 }, 'b']);
  });
  test('an item in kilos is compared by the kilo, also when more products are sold by the number (list 12, S-48)', () => {
    // 4,5 kg of apples, usually sold in bags of six: nobody knows how many of those are 4,5 kg
    const six = (store: string, cents: number) => at(store, cents, { sizeNorm: 6 });
    const apples = [six('a', 307), six('a', 320), kg('a', 274, 1.5), six('b', 188), six('b', 210), kg('b', 290, 1.5)];
    const m = model([apples], { unit: ['kg'], qty: [4.5], usual: 'a' });
    expect([costs(m), best(m), m.cheaper.plans.one_store]).toEqual([{ a: 822, b: 870 }, 'a', false]);
    expect(costs(model([apples], { unit: ['kg'], qty: [4.5], wanted: { 1: { name: 'x', unit: 'pc', sizeNorm: 6 } } }))).toEqual({ a: 822, b: 870 });
    expect(costs(model([apples], { qty: [1] }))).toEqual({ a: 307, b: 188 }); // one pack of apples
  });
  test('a shop without any price for it may still have it in another size', () => {
    const waits: Judged = { ...kg('b', 350, 0.45), verdict: 'alternative', unjudged: true };
    expect(best(model([[kg('a', 400, 0.5), kg('c', 449, 0.5), waits]], choices[0]))).toBeNull();
  });
  test('what a plan saves on the usual shop is counted on the owner\'s pack too', () => {
    const coffee = [[kg('a', 799, 0.5), kg('a', 499, 0.45), kg('b', 549, 0.5)], [at('a', 1000), at('b', 1000)]];
    const m = model(coffee, { ...choices[0], usual: 'a' });
    expect([m.cheaper.plans.one_store, m.plans.one_store.byStore]).toEqual([true, { b: [1, 2] }]); // 2,50, though a has 450 g for 4,99
  });
  test('the shop\'s own app goes before the price file: a cheaper pack that only the file has is a doubt, an older price of the same pack is none', () => {
    const file = (cents: number, size: number, title: string) => kg('b', cents, size, { kind: 'file', sourceId: 'checkjebon', title });
    const other = model(cheese(file(350, 0.45, 'y'))), same = model(cheese(file(350, 0.5, 'x')));
    expect([costs(other), best(other), costs(same), best(same)]).toEqual([{ a: 400, b: 449 }, null, { a: 400, b: 449 }, 'a']);
  });
});

describe('what is called cheaper (S-46, S-51, S-53): from € 2 at the least, in words, never with an amount', () => {
  const rows = (...more: Judged[]) => [[at('a', 300), at('b', 900), ...more], [at('a', 900), at('b', 280)]];
  test('two shops, when they save that whatever is not known about the products that are bought elsewhere', () => {
    expect(model(rows()).cheaper.split).toBe(true); // 6,00
    expect([perhaps('b', 700), unjudged('b', 700), perhaps('b', 490), perhaps('b', 510), perhaps('a', 250), dropped(perhaps('b', 400))].map((x) => model(rows(x)).cheaper.split)).toEqual([true, true, false, true, true, true]);
  });
  // "Cheaper at two shops" is read as: cheaper than at any one. The single-shop plan is only the cheapest of those that surely have everything.
  test('not when another shop that perhaps has everything comes within € 2,00 of them (S-49)', () => {
    const third = (x: Judged) => model([[at('a', 300), at('b', 900), at('c', 320)], [at('a', 900), at('b', 280), x]]);
    const m = third(perhaps('c', 300));
    expect([m.plans.two_stores.totalCents, Object.keys(m.plans.one_store.byStore), m.cheaper.split]).toEqual([580, ['b'], false]); // 6,20 at c alone, if that is it
    expect([unjudged('c', 300), perhaps('c', 459), perhaps('c', 460), dropped(perhaps('c', 300))].map((x) => third(x).cheaper.split)).toEqual([false, false, true, true]);
    expect(defaultPlan(m, null)).toBe('two_stores'); // it is still the cheapest way that is known
  });
  test('a plan beside the usual shop, also when that is not known to have a product', () => {
    const coffee = (...more: Judged[]) => model([[at('a', 799), at('b', 549), ...more], [at('a', 1000), at('b', 1000)]], { usual: 'a' }).cheaper.plans.one_store;
    expect([coffee(), coffee(perhaps('a', 749)), coffee(perhaps('a', 700)), coffee(perhaps('b', 500))]).toEqual([true, true, false, true]);
    expect(model([[at('b', 549), at('c', 600)], [at('a', 1000), at('b', 700), at('c', 950)]], { usual: 'a' }).cheaper.plans.one_store).toBe(true); // 3,00 on the second one
  });
  test('nothing without a usual shop, or with a question open; and no amount in the model', () => {
    const none = { split: false, plans: { one_store: false, two_stores: false, per_item: false } };
    expect(model(rows()).cheaper.plans).toEqual(none.plans);
    expect(model(rows(), { complete: false, usual: 'a' }).cheaper).toEqual(none);
    const m = model(rows(), { usual: 'a' });
    expect([m, ...Object.values(m.plans)].flatMap((x) => Object.keys(x)).filter((k) => /saving|thirdStop/i.test(k))).toEqual([]);
  });
});

describe('the products the owner is asked about (S-52)', () => {
  const kilo = (store: string, cents: number, size: number, over: Partial<Quote> = {}) => at(store, cents, { sizeNorm: size, unit: 'kg', ...over });
  const asked = (rows: Judged[], o: Options = {}) => { const it = model([rows, [at('a', 100), at('b', 100)]], o).items.get(1)!; return it.asks.map((x) => [x.quote.store, x.quote.priceCents, x.cents]); };
  test('one that would be cheaper than the price of its shop, and every one where the shop has no price; not a dearer one, nor another product', () => {
    expect(asked([at('a', 129), perhaps('a', 99), perhaps('a', 140), perhaps('b', 250), dropped(perhaps('b', 50))])).toEqual([['a', 99, 99], ['b', 250, 250]]);
    expect(asked([at('a', 129), at('b', 120)])).toEqual([]);
  });
  test('for the quantity on the list, with its offer, so that it can be held against the prices above it', () => {
    expect(asked([at('a', 129), { ...perhaps('b', 99), quote: { ...perhaps('b', 99).quote, offer: parseOffer('1+1 gratis', null, null) } }], { qty: [4] })).toEqual([['b', 99, 198]]);
  });
  test('not a size that is not compared, nor a receipt: those say why they do not count', () => {
    const rows = [kilo('a', 449, 0.5), { ...kilo('b', 120, 0.1), verdict: 'alternative' as const }, { ...kilo('b', 399, 0.45, { kind: 'receipt', sizeNorm: null, unit: null }), verdict: 'alternative' as const }];
    const it = model([rows]).items.get(1)!;
    expect([it.asks, it.alternatives.length]).toEqual([[], 2]);
    const open = model([[at('a', 129), perhaps('a', 140)]]).items.get(1)!;
    expect([open.asks, open.alternatives.map((q) => q.priceCents)]).toEqual([[], [140]]);
  });
  test('at most three a shop: first what the classifier doubted, the cheapest first, then what nobody judged, as the shop gave it; the same product of two sources once', () => {
    const named = (j: Judged, title: string, over: Partial<Quote> = {}): Judged => ({ ...j, quote: { ...j.quote, title, ...over } });
    const rows = [at('a', 200), named(unjudged('b', 150), 'p'), named(unjudged('b', 90), 'q'), named(perhaps('b', 130), 'r'), named(perhaps('b', 110), 's'), named(perhaps('b', 111), 's', { kind: 'file', sourceId: 'checkjebon' }), named(unjudged('a', 80), 't')];
    expect(asked(rows)).toEqual([['a', 80, 80], ['b', 110, 110], ['b', 130, 130], ['b', 150, 150]]);
  });
});

// Review of step 8, Critical 1 (S-61): the sheet of one item says "Cheapest found" too, by the same rules as the list.
describe('the cheapest shop found for one item (S-61)', () => {
  const kg = (store: string, cents: number, size: number, over: Partial<Quote> = {}) => at(store, cents, { sizeNorm: size, unit: 'kg', ...over });
  const file = (j: Judged, title = 'y'): Judged => ({ ...j, quote: { ...j.quote, kind: 'file', sourceId: 'checkjebon', title } });
  const usual: Options = { wanted: { 1: { name: 'x', unit: 'kg', sizeNorm: 0.5 } } };
  const named = (rows: Judged[], o: Options = {}) => { const it = model([rows], o).items.get(1)!; return it.named ? it.best!.store : null; };
  const big = kg('b', 449, 0.5);
  test('a smaller pack that costs less is not cheaper: 250 g for 2,49 beside 500 g for 4,49', () => {
    const rows = [kg('a', 249, 0.25), big];
    expect([named(rows), named(rows, usual)]).toEqual([null, null]); // 4,98 for as much
    expect(named([kg('a', 220, 0.25), big])).toBe('a'); // 4,40
  });
  test('nor is one of which nobody knows what is in it, unless half of the usual size would do', () => {
    expect([named([sizeless('a', 399), big]), named([sizeless('a', 224), big]), named([kg('a', 400, 0.5), sizeless('b', 700)])]).toEqual([null, 'a', null]);
    expect(named([sizeless('a', 100), sizeless('b', 449)])).toBe('a'); // 2,00 at the most against 2,24 at the least
  });
  test('for kilos or litres nobody can say how much a pack without a size gives: then no shop is named, however cheap it looks', () => {
    // 4,5 l of cola: "COLA" for 0,72 on a receipt is a bottle of half a litre, and three of 1,5 l cost 4,89
    const cola = [sizeless('a', 72), at('b', 163, { sizeNorm: 1.5, unit: 'l' })], o: Options = { unit: ['l'], qty: [4.5] };
    expect([named(cola, o), named([at('a', 72, { sizeNorm: 1.5, unit: 'l' }), cola[1]], o), named([...cola.slice(1), at('c', 150, { sizeNorm: 1.5, unit: 'l' }), sizeless('a', 900)], o)]).toEqual([null, 'a', null]);
  });
  test('nor when another shop has a cheaper pack that only the price file knows; an older price of the same pack is no doubt', () => {
    const rows = (j: Judged) => [kg('a', 400, 0.5), big, j];
    expect([named(rows(file(kg('b', 350, 0.5)))), named(rows(file(kg('b', 350, 0.5), 'x')))]).toEqual([null, 'a']);
    expect(named([...rows(file(kg('b', 350, 0.5))).slice(0, 2), file(kg('a', 350, 0.5))])).toBe('a'); // its own cheaper pack makes it no dearer
  });
  test('a product that is perhaps the one, or that nobody judged, is a doubt at any shop; not a dearer one, nor another product', () => {
    const two = [at('a', 129), at('b', 120)];
    expect([named(two), named([...two, perhaps('a', 125)]), named([...two, perhaps('a', 115)]), named([...two, unjudged('c', 100)]), named([...two, unjudged('c', 121)]), named([...two, dropped(perhaps('a', 50))])]).toEqual(['b', 'b', null, null, 'b', 'b']);
    expect(named([...two, perhaps('b', 90)])).toBeNull(); // the sheet asks about it under this very line
    expect(named([at('a', 449, { sizeNorm: 0.5, unit: 'kg' }), kg('b', 480, 0.5), { ...kg('b', 460, 1), verdict: 'alternative', yes: 0.7 }])).toBeNull(); // more at the till, half the price for as much
  });
  test('beside the owner\'s own pack another size is no doubt (S-42)', () => {
    const rows = [kg('a', 400, 0.5), big, { ...kg('b', 350, 0.45), verdict: 'alternative' as const, yes: 0.7 }];
    expect([named(rows), named(rows, usual)]).toEqual([null, 'a']);
  });
  test('it takes a price at two shops and every answer; a guess is not found, so it is no rival (P-7); at the same price the first is not dearer', () => {
    const two = [at('a', 100), at('b', 100)];
    expect([named([at('a', 100)]), named([perhaps('a', 50)]), named(two), named(two, { complete: false })]).toEqual([null, null, 'a', null]);
    // c asks three quarters of what the others ask, so it is guessed below them
    const rest = [[at('a', 200), at('b', 210), at('c', 150)], [at('a', 300), at('b', 310), at('c', 230)], [at('a', 400), at('b', 410), at('c', 300)]];
    const first = (row: Judged[]) => { const it = model([row, ...rest]).items.get(1)!; return [it.lines.map((l) => [l.store, !!l.estimated]), it.named]; };
    expect(first([at('a', 100), at('b', 110)])).toEqual([[['c', true], ['a', false], ['b', false]], true]);
    expect(first([at('a', 100)])).toEqual([[['c', true], ['a', false], ['b', true]], false]);
  });
});

// Re-review of step 8, point B (S-68): what no item's sheet may lean on, no other claim may either.
describe('a pack of unknown content, for an item in kilos or litres', () => {
  const litre = (store: string, cents: number, size = 1.5) => at(store, cents, { sizeNorm: size, unit: 'l' });
  const o: Options = { unit: ['l'], qty: [4.5], usual: 'b' };
  const said = (rows: Judged[][]) => { const m = model(rows, o); return { best: best(m), split: m.cheaper.split, one: m.cheaper.plans.one_store, item: m.items.get(1)!.named }; };
  const bread = (a: number, b: number) => [at('a', a), at('b', b)];
  test('no shop is the cheapest for the list: "COLA" for 0,72 counts as three bottles of 1,5 l, and nine of half a litre cost 6,48', () => {
    const m = model([[sizeless('a', 72), litre('b', 163)], bread(139, 179)], o);
    expect([m.totals.map((t) => [t.store, t.totalCents]), best(m), m.items.get(1)!.named]).toEqual([[['a', 355], ['b', 668]], null, false]);
    expect(said([[litre('a', 72), litre('b', 163)], bread(139, 179)])).toMatchObject({ best: 'a', item: true });
  });
  test('nor because the other shop has such a pack: it can hold more than Kompas takes it for', () => {
    expect(said([[sizeless('a', 400), litre('b', 163)], bread(179, 139)]).best).toBeNull(); // 12,00 and 1,79; one jug of 5 l would do for 4,00
    expect(said([[litre('a', 400), litre('b', 163)], bread(179, 139)]).best).toBe('b');
  });
  test('nor are two shops or the plan cheaper, when the plan buys such a pack', () => {
    const rows = (cola: Judged) => [[cola, litre('b', 163)], bread(139, 479), [at('a', 900), at('b', 400)]];
    expect(said(rows(litre('a', 72)))).toMatchObject({ split: true });
    expect(said(rows(sizeless('a', 72)))).toMatchObject({ split: false });
    expect([said(rows(litre('a', 72)).slice(0, 2)).one, said(rows(sizeless('a', 72)).slice(0, 2)).one]).toEqual([true, false]); // beside b, the usual shop
  });
  test('but they are, when both plans buy it at the same shop and no other shop has everything', () => {
    // a has the cola of unknown size and is the only one with cheese: whatever the cola holds, the bread is 3,00 less at b
    const m = model([[sizeless('a', 72), litre('b', 163)], bread(500, 200), [at('a', 300)]], o);
    expect([Object.keys(m.plans.one_store.byStore), m.plans.two_stores.byStore, m.cheaper.split]).toEqual([['a'], { a: [1, 3], b: [2] }, true]);
  });
  test('one pack without a size, for an item that is not counted in litres, is still taken for half to twice the usual one (S-35)', () => {
    const m = model([[sizeless('a', 72), sizeless('b', 163)], bread(500, 200), [at('a', 200), at('b', 700)]], { ...o, unit: [null], qty: [1] });
    expect(m.cheaper.split).toBe(true); // 3,00 on the bread, whatever the cola holds
  });
});

// Review of step 8, Important 1 (S-62): "Counted from now on" has to be true.
describe('a yes is asked only where it makes the product the price of its shop (S-62)', () => {
  const kg = (store: string, cents: number, size: number, over: Partial<Quote> = {}) => at(store, cents, { sizeNorm: size, unit: 'kg', ...over });
  const open = (j: Judged): Judged => ({ ...j, verdict: 'alternative', yes: 0.7 });
  /** What is asked about a's product, and whether it is a's price once the owner said yes. */
  const asked = (rows: Judged[], about: Judged, o: Options = {}) => {
    const all = [...rows, about], it = model([all], o).items.get(1)!;
    const yes = model([all.map((j) => (j === about ? { ...j, verdict: 'use' as const, owner: true as const } : j))], o).items.get(1)!;
    return [it.asks.map((x) => x.counts), yes.lines.find((l) => l.store === about.quote.store)?.chosen === about.quote];
  };
  const half = [kg('a', 449, 0.5), kg('b', 460, 0.5)];
  test.each<[string, Judged[], Judged, boolean]>([
    ['a pack without a size, where the shop has one with a size', half, open(sizeless('a', 350)), false],
    ['one piece beside packs by weight', half, open(at('a', 350)), false],
    ['a pack that only the price file has, where the app has another', half, open(kg('a', 350, 0.5, { kind: 'file', sourceId: 'checkjebon', title: 'y' })), false],
    ['a cheaper pack of the same size', half, open(kg('a', 350, 0.5)), true],
    ['a pack without a size, where the shop has no price', half.slice(1), open(sizeless('a', 350)), true],
    ['a pack without a size, where its price is of one too', [sizeless('a', 449), kg('b', 460, 0.5)], open(sizeless('a', 350)), true],
    ['a pack without a size, where the shop is only known from a receipt', [kg('a', 449, 0.5, { kind: 'receipt', sourceId: 'receipts' }), kg('b', 460, 0.5)], open(sizeless('a', 350)), true],
  ])('%s', (_what, rows, about, counts) => { expect(asked(rows, about)).toEqual([[counts], counts]); });
  test.each([99, 94])('the same product from the shop\'s app for 0,99 and from the price file for %d is one question, and a yes makes the app\'s the price (S-69)', (cents) => {
    const app = open(kg('a', 99, 0.5, { title: 'pak' })), file = open(kg('a', cents, 0.5, { title: 'pak', kind: 'file', sourceId: 'checkjebon', fetchedAt: '2026-10-03T08:00:00.000Z' }));
    for (const two of [[app, file], [file, app]]) {
      expect(model([[kg('a', 129, 0.5), ...two]]).items.get(1)!.asks).toEqual([{ quote: app.quote, cents: 99, counts: true }]);
      const yes = model([[kg('a', 129, 0.5), ...two.map((j) => ({ ...j, verdict: 'use' as const }))]]).items.get(1)!;
      expect(yes.best!.chosen).toBe(app.quote);
    }
  });
});

describe('which plan the owner is offered first', () => {
  test('two shops only from € 2,00 on: with € 1,90 to save it is the single shop', () => {
    const rows = (b: number) => [[at('a', 300), at('b', 500)], [at('a', 500), at('b', b)]];
    const little = model(rows(310)), enough = model(rows(300));
    expect([little.cheaper.split, worthSplitting(little), defaultPlan(little, null)]).toEqual([false, false, 'one_store']);
    expect([enough.cheaper.split, worthSplitting(enough), defaultPlan(enough, null)]).toEqual([true, true, 'two_stores']);
    expect(defaultPlan(little, 'two_stores')).toBe('two_stores'); // what the owner chose stays
  });
  test('two shops when the tenth product is only at the other one, and the first has it on a guess (S-24); the single shop when that is surely the best (S-26)', () => {
    const m = (complete: boolean) => model([...Array.from({ length: 9 }, () => [at('a', 100), at('b', 130)]), [at('b', 200)]], { complete });
    expect(m(false).plans.one_store).toMatchObject({ totalCents: 1054, estimatedItems: 1, byStore: { a: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } });
    expect([best(m(false)), defaultPlan(m(false), null)]).toEqual([null, 'two_stores']);
    expect([best(m(true)), m(true).cheaper.split, defaultPlan(m(true), null)]).toEqual(['a', false, 'one_store']); // 11,80 at the most against 13,70
  });
  test('the best shop when there is one, unless the split names a saving (S-26)', () => {
    const split = model([[at('a', 300), at('b', 500)], [at('a', 500), at('b', 280)]]);
    expect([best(split), split.cheaper.split, defaultPlan(split, null)]).toEqual(['b', true, 'two_stores']);
    const alone = model(gap);
    expect([best(alone), alone.cheaper.split, defaultPlan(alone, null), defaultPlan(alone, 'two_stores')]).toEqual(['c', false, 'one_store', 'two_stores']);
  });
  test('two shops when one has not everything', () => {
    const m = model([[at('a', 300), at('b', 500)], [at('a', 500)], [at('b', 300)]]);
    expect([m.cheaper.split, defaultPlan(m, null)]).toEqual([false, 'two_stores']);
  });
  test('but not for a product that the second shop is only guessed to have', () => {
    // six products: one shop has five of them, two shops have all six, the sixth for certain or on a guess
    const plan = (notHere: number[], estimatedItems: number): Plan => ({ totalCents: 0, priced: 6, unpriced: 0, byStore: {}, notHere, estimatedItems });
    const m = (guessed: number): PriceModel => ({ ...model([[at('a', 100)]]), plans: { one_store: plan([6], 0), two_stores: plan([], guessed), per_item: plan([], 0) } });
    expect([worthSplitting(m(0)), worthSplitting(m(1))]).toEqual([true, false]);
  });
});

// ---- from the phone's own copy of the prices ----------------------------------------------------------------------------

const PIECE = { sizeNorm: 1, unit: 'pc' as const };
/** Judged before to be the product. */
const right = (text: string, store: string) => ({ wantedNorm: itemNorm(text), store, titleNorm: itemNorm(text), ...PIECE, verdict: 'use' as const, yes: 0.95, promptVersion: EQUIVALENCE_VERSION, judgedAt: NOW.toISOString() });
type Kept = [text: string, store: string, cents: number, kind: 'app' | 'file' | 'receipt', from: string];
const NOW = new Date('2026-10-05T20:00:00Z'); // 22:00 in Amsterdam
async function kept(rows: Kept[], o: { stores?: string[]; shoppingDay?: string } = {}) {
  const { db } = makeTestDb();
  const id = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: o.stores ?? ['ah', 'lidl'], shoppingDay: o.shoppingDay }, NOW);
  for (const text of new Set(rows.map((r) => r[0]))) await addItem(db, { listId: id, text, productId: null, origin: 'typed' }, NOW);
  await saveVerdicts(db, rows.filter((r) => r[3] !== 'receipt').map((r) => right(r[0], r[1])));
  await saveQuotes(db, rows.map(([text, storeKey, priceCents, kind, fetchedAt]) => ({ queryNorm: itemNorm(text), storeKey, sourceId: kind === 'receipt' ? 'receipts' : kind === 'file' ? 'checkjebon' : storeKey, kind, title: text, ...PIECE, priceCents, unitPriceCents: null, offerJson: null, url: null, fetchedAt, cachedAt: NOW.toISOString() })));
  const read = async (when: string, over: { outcome?: Outcome } = { outcome: { complete: true, failed: {} } }) => (await listPriceModel(db, (await getList(db, id))!, new Date(when), async () => null, over)).model!;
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
  });
  test('when nothing is left there is no model', async () => {
    const { db, id } = await kept([['melk', 'lidl', 90, 'receipt', '2026-07-07']]);
    const list = (await getList(db, id))!;
    expect((await listPriceModel(db, list, new Date('2026-10-05T22:01:00Z'), async () => null)).model).toBeNull();
  });
});

test('a list whose check left a question open names no best shop and no saving; nor does one that was never checked by this version', async () => {
  const { read } = await kept([['melk', 'ah', 300, 'app', TODAY], ['melk', 'lidl', 500, 'app', TODAY], ['brood', 'ah', 500, 'app', TODAY], ['brood', 'lidl', 280, 'app', TODAY]]);
  const all = await read(NOW.toISOString()), some = await read(NOW.toISOString(), { outcome: { complete: false, failed: {} } }), never = await read(NOW.toISOString(), {});
  expect([best(all), all.cheaper.split]).toEqual(['lidl', true]); // 7,80 against 8,00; both shops 5,80
  for (const m of [some, never]) expect([best(m), m.cheaper.split, m.totals.map((t) => t.totalCents)]).toEqual([null, false, [780, 800]]);
});

// a: three products of 0,80 and a coffee of 9,00 that was asked at eight for another list; b 9,30; c 10,10
describe('a price that has passed its age is not guessed again (S-24)', () => {
  const rows = (title: string) => {
    const now: Kept[] = ['melk', 'brood', 'kaas'].flatMap((t): Kept[] => [[t, 'ah', 80, 'app', TODAY], [t, 'lidl', 100, 'app', TODAY], [t, 'jumbo', 110, 'app', TODAY]]);
    return { now: [...now, ['koffie', 'lidl', 630, 'app', TODAY], ['koffie', 'jumbo', 680, 'app', TODAY]] as Kept[], old: { queryNorm: 'koffie', storeKey: 'ah', sourceId: 'ah', kind: 'app' as const, title, ...PIECE, priceCents: 900, unitPriceCents: null, offerJson: null, url: null, fetchedAt: '2026-10-05T12:00:00.000Z', cachedAt: '2026-10-05T12:00:00.000Z' } };
  };
  test('Albert Heijn\'s coffee cost 9,00 this morning: the shop lacks it now, and is not the best at a guess of 4,99', async () => {
    const { now, old } = rows('koffie');
    const { db, read } = await kept(now, { stores: ['ah', 'lidl', 'jumbo'] });
    await saveQuotes(db, [old]);
    const m = await read(NOW.toISOString());
    expect(m.totals.map((t) => [t.store, t.totalCents, t.estimated, t.missing, t.best])).toEqual([['lidl', 930, 0, 0, true], ['jumbo', 1010, 0, 0, false], ['ah', 240, 0, 1, false]]);
  });
  test('what was judged to be another product says nothing about its coffee: that is guessed', async () => {
    const { now, old } = rows('koffiemelk');
    const { db, read } = await kept(now, { stores: ['ah', 'lidl', 'jumbo'] });
    await saveQuotes(db, [old]);
    await saveVerdicts(db, [{ wantedNorm: 'koffie', store: 'ah', titleNorm: 'koffiemelk', ...PIECE, verdict: 'drop', yes: 0.01, promptVersion: EQUIVALENCE_VERSION, judgedAt: NOW.toISOString() }]);
    expect((await read(NOW.toISOString())).totals.find((t) => t.store === 'ah')).toMatchObject({ estimated: 1, missing: 0 });
  });
});

test('a tap on a product chooses the product, not a size: the lists read the same as when Kompas linked it (S-43)', async () => {
  // Lidl's 450 g for 3,50, judged to be the product or not judged yet
  for (const [source, known, lidl, shop] of [['manual', true, 350, 'lidl'], ['ai', true, 350, 'lidl'], ['manual', false, 449, null], ['ai', false, 449, null]] as const) {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
    const productId = await upsertProduct(db, 'Kaas', sub.id, null);
    await setWordLink(db, 'kaas', productId, source, source === 'ai' ? 0.97 : null);
    const id = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: ['ah', 'lidl'] }, NOW);
    const item = await addItem(db, { listId: id, text: 'kaas', productId, origin: 'typed' }, NOW);
    for (const [store, priceCents, sizeNorm] of [['ah', 400, 0.5], ['lidl', 449, 0.5], ['lidl', 350, 0.45]] as const) {
      if (known || sizeNorm === 0.5) await saveVerdicts(db, [{ ...right('kaas', store), unit: 'kg', sizeNorm }]);
      await saveQuotes(db, [{ queryNorm: 'kaas', storeKey: store, sourceId: store, kind: 'app', title: 'kaas', unit: 'kg', sizeNorm, priceCents, unitPriceCents: null, offerJson: null, url: null, fetchedAt: TODAY, cachedAt: TODAY }]);
    }
    const m = (await listPriceModel(db, (await getList(db, id))!, NOW, async () => null, { outcome: { complete: true, failed: {} } })).model!;
    expect([source, known, costs(m, item), best(m)]).toEqual([source, known, { ah: 400, lidl }, shop]);
  }
});

test('the questions about a product know whether the list counts it in packs', async () => {
  const { db, id } = await kept([['melk', 'ah', 100, 'app', TODAY]]);
  const some = await addItem(db, { listId: id, text: 'gehakt', productId: null, qty: 1, unit: 'kg', origin: 'typed' }, NOW);
  expect([...(await cachedListQuotes(db, id, NOW)).wanted].map(([item, x]) => [item === some, x.byQuantity])).toEqual([[false, undefined], [true, 'kg']]);
});

test('after the shopping day the offers of today count, not those of that day (S-23)', async () => {
  const { db, id } = await kept([['koffie', 'lidl', 399, 'app', TODAY]], { shoppingDay: '2026-10-07' });
  const sat = new Date('2026-10-10T10:00:00Z').toISOString();
  await saveVerdicts(db, [right('koffie', 'ah')]);
  await saveQuotes(db, [{ queryNorm: 'koffie', storeKey: 'ah', sourceId: 'ah', kind: 'app', title: 'koffie', ...PIECE, priceCents: 499, unitPriceCents: null, offerJson: JSON.stringify(parseOffer('nu 2,99', '2026-10-08', '2026-10-11')), url: null, fetchedAt: sat, cachedAt: sat },
    { queryNorm: 'koffie', storeKey: 'lidl', sourceId: 'lidl', kind: 'app', title: 'koffie', ...PIECE, priceCents: 399, unitPriceCents: null, offerJson: null, url: null, fetchedAt: sat, cachedAt: sat }]);
  const m = (await listPriceModel(db, (await getList(db, id))!, new Date(sat), async () => null)).model!;
  expect(m.items.get(1)!.best).toMatchObject({ store: 'ah', cents: 299, offerApplied: true });
});

test('the chip of an offer speaks of the packs that are bought: 3 kg from packs of 2 kg is two packs', () => {
  const half = parseOffer('2e halve prijs', null, null);
  const line = model([[at('a', 400, { sizeNorm: 2, unit: 'kg', offer: half })]], { unit: ['kg'], qty: [3] }).items.get(1)!.lines[0];
  expect([line.cents, offerChip(line, 3, DAY, 'en', 'kg')?.chip]).toEqual([600, '2nd half price']);
});

test('a chosen plan keeps where each price came from and its day, a guess as such; "Back to prices" forgets them', async () => {
  const { db, id, read } = await kept([
    ['melk', 'ah', 100, 'app', TODAY], ['melk', 'lidl', 60, 'receipt', '2026-09-03'], ['brood', 'ah', 200, 'app', TODAY], ['brood', 'lidl', 150, 'receipt', '2026-09-20'],
    ['kaas', 'ah', 300, 'app', TODAY], ['kaas', 'lidl', 200, 'app', TODAY], ['ei', 'ah', 400, 'app', TODAY],
  ]);
  const m = await read(NOW.toISOString());
  expect(m.plans.one_store).toMatchObject({ totalCents: 677, estimatedItems: 1 }); // the eggs at two thirds of € 4,00
  await choosePlan(db, id, 'one_store', m, NOW);
  const planned = async () => (await loadListDetail(db, id))!.items.map((i) => [i.text, i.plannedStore, i.plannedCents, i.plannedSource, i.plannedDay]);
  expect(await planned()).toEqual([
    ['melk', 'lidl', 60, 'receipts', '2026-09-03'], ['brood', 'lidl', 150, 'receipts', '2026-09-20'], ['kaas', 'lidl', 200, 'lidl', '2026-10-05'], ['ei', 'lidl', 267, 'estimate', '2026-10-05'],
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
