import { shopTotals, SPLIT_MIN_CENTS, sureSaving } from '../basketTotals';
import { estimateMissing, type EstimateItem, type Limits } from '../estimate';
import { plans, savingOn, type Plan, type PlanItem, type PlanKind } from '../plans';

// Clarity C11 step 4: the total of a whole list per shop, which shop may be called the best, and what two shops really save.
type Price = number | { guess: number; low: number; high: number } | { real: number; low: number };
const pi = (itemId: number, per: Record<string, Price>): PlanItem => ({
  itemId,
  perStore: new Map(Object.entries(per).map(([s, c]) => [s, typeof c === 'number' ? c : 'guess' in c ? c.guess : c.real])),
  estimated: new Set(Object.entries(per).filter(([, c]) => typeof c !== 'number' && 'guess' in c).map(([s]) => s)),
  limits: new Map(Object.entries(per).flatMap(([s, c]): [string, Limits][] => (typeof c === 'number' ? [] : [[s, { low: c.low, high: 'guess' in c ? c.high : c.real }]]))),
});
const list = (...rows: Record<string, Price>[]) => rows.map((r, n) => pi(n + 1, r));
const best = (items: PlanItem[]) => shopTotals(items).find((t) => t.best)?.store ?? null;
/** What the best two shops surely save on the best single one; null when it is not worth the stop. */
const splitSaving = (items: PlanItem[], p: Record<PlanKind, Plan>) => { const cents = sureSaving(items, p.one_store, p.two_stores); return cents !== null && cents >= SPLIT_MIN_CENTS ? cents : null; };
/** What a plan surely saves on the usual shop. */
const saved = (items: PlanItem[], plan: Plan, usual = 'a') => savingOn(usual, items, plan.byStore);
const split = (items: PlanItem[]) => splitSaving(items, plans(items, null));

// the demo list with its one guess: Jumbo's bread, between Lidl's € 1,35 and Albert Heijn's € 1,59
const demo = list(
  { ah: 189, lidl: 169, jumbo: 189 }, { ah: 179, lidl: 149, jumbo: 169 }, { ah: 159, lidl: 135, jumbo: { guess: 152, low: 135, high: 159 } }, { ah: 487, lidl: 599, jumbo: 629 },
  { ah: 289, lidl: 249, jumbo: 279 }, { ah: 248, lidl: 198, jumbo: 230 }, { ah: 400, lidl: 300, jumbo: 350 }, { ah: 1297, lidl: 1049, jumbo: 1235 },
  { ah: 159, jumbo: 129 }, { ah: 499, lidl: 379, jumbo: 459 }, { ah: 289, lidl: 219, jumbo: 249 }, {},
);

test('the demo list: shops with the whole list first, the cheapest of them first; Jumbo is the best with its bread at the dearest too', () => {
  expect(shopTotals(demo)).toEqual([
    { store: 'jumbo', totalCents: 4070, priced: 10, estimated: 1, missing: 0, best: true }, // 40,77 at the dearest, against 41,95
    { store: 'ah', totalCents: 4195, priced: 11, estimated: 0, missing: 0, best: false },
    { store: 'lidl', totalCents: 3446, priced: 10, estimated: 0, missing: 1, best: false },
  ]);
});

test('the demo list: the plans count their guesses, and the bread is no saving', () => {
  const p = plans(demo, 'ah');
  expect(p.one_store).toMatchObject({ totalCents: 4070, estimatedItems: 1 });
  expect(p.two_stores).toMatchObject({ totalCents: 3493, estimatedItems: 0 });
  expect(p.per_item).toMatchObject({ totalCents: 3463, estimatedItems: 0 });
  expect([p.one_store, p.two_stores, p.per_item].map((x) => saved(demo, x, 'ah'))).toEqual([118, 702, 732]); // the first: (41,95 - 1,59) - (40,70 - 1,52)
  expect(splitSaving(demo, p)).toBe(560); // (40,70 - 1,52) - (34,93 - 1,35)
});

describe('which shop may be called the best', () => {
  test('a shop that has everything beside one that lacks the dear product: the low total is not the best', () => {
    // bread, milk, coffee; b has no coffee
    const items = list({ a: 200, b: 180, c: 210 }, { a: 150, b: 130, c: 160 }, { a: 1000, c: 1010 });
    expect(shopTotals(items).map((t) => [t.store, t.totalCents, t.missing, t.best])).toEqual([['a', 1350, 0, true], ['c', 1380, 0, false], ['b', 310, 1, false]]);
    expect(plans(items, null).one_store.byStore).toEqual({ a: [1, 2, 3] });
  });

  test('one shop with everything has nothing to be compared with; nor has a list compared in one shop', () => {
    expect(best(list({ a: 200, b: 180 }, { a: 1000 }))).toBeNull();
    expect(best(list({ a: 200 }, { a: 1000 }))).toBeNull();
    expect(best([])).toBeNull();
  });

  test('guesses at their dearest: from the cent on where the other shop can no longer be cheaper', () => {
    const at = (high: number) => list({ a: 100, b: 90 }, { a: 200, b: 190 }, { a: 300, b: 290 }, { a: 400, b: { guess: 380, low: 380, high } });
    expect(best(at(430))).toBeNull(); // b 9,50, but 10,00 when the guess is at its dearest: as dear as a
    expect(best(at(429))).toBe('b'); // 9,99 at the dearest
    expect(shopTotals(at(430)).map((t) => t.store)).toEqual(['a', 'b']); // and the guess is no reason to go to b
    expect(plans(at(430), null).one_store.byStore).toEqual({ a: [1, 2, 3, 4] });
    expect(plans(at(429), null).one_store).toMatchObject({ totalCents: 950, estimatedItems: 1, byStore: { b: [1, 2, 3, 4] } });
  });

  test('the other shop\'s guesses are taken at their cheapest', () => {
    const items = (low: number) => list({ a: 100, b: 110 }, { a: 200, b: 210 }, { a: 300, b: 310 }, { a: 400, b: { guess: 420, low, high: 450 } });
    expect(best(items(371))).toBe('a'); // b costs 10,01 at the least
    expect(best(items(370))).toBeNull();
  });

  test('a rival that has a cheaper product nobody judged yet counts at that price (S-22); the totals stay', () => {
    const items = (low: number) => list({ a: { real: 129, low }, b: 115 }, { a: 2000, b: 2000 });
    expect(best(items(95))).toBeNull(); // a can turn out 20,95 against 21,15
    expect(best(items(116))).toBe('b');
    expect(shopTotals(items(95)).map((t) => [t.store, t.totalCents])).toEqual([['b', 2115], ['a', 2129]]);
  });

  test('two shops equal to the cent: neither; one cent apart: the cheaper', () => {
    expect(best(list({ a: 300, b: 200 }, { a: 200, b: 300 }))).toBeNull();
    expect(best(list({ a: 300, b: 199 }, { a: 200, b: 300 }))).toBe('b');
  });

  test('a list of one product', () => {
    expect(best(list({ a: 100, b: 120 }))).toBe('a');
    expect(split(list({ a: 100, b: 120 }))).toBeNull();
  });

  test('no shop has the whole list: no best, and the first is the one whose gap costs least', () => {
    // bread, gum, coffee: a lacks the gum of 0,50, b lacks the coffee of 10,49
    const items = list({ a: 200, b: 210 }, { b: 50 }, { a: 1049 });
    expect(shopTotals(items).map((t) => [t.store, t.totalCents, t.missing, t.best])).toEqual([['a', 1249, 1, false], ['b', 260, 1, false]]);
    expect(plans(items, null).one_store.byStore).toEqual({ a: [1, 3] }); // 12,49 + 0,50 is less than 2,60 + 10,49
    expect(split(items)).toBeNull();
  });

  test('most of the list has to be known: 7 of 10 products with a price somewhere, not 6', () => {
    const ten = (known: number) => list(...Array.from({ length: 10 }, (_, i): Record<string, Price> => (i < known ? { a: 100, b: 120 } : {})));
    expect(best(ten(7))).toBe('a');
    expect(best(ten(6))).toBeNull();
  });
});

describe('what a guess may do in a plan', () => {
  test('it never wins from a real price of a shop in the plan, however low it is', () => {
    const items = list({ a: 100, b: { guess: 70, low: 70, high: 100 } }, { a: 200, b: 150 }, { a: 300, b: 310 });
    const p = plans(items, 'a');
    for (const k of ['two_stores', 'per_item'] as const) expect(p[k]).toMatchObject({ totalCents: 550, estimatedItems: 0, byStore: { a: [1, 3], b: [2] } });
    expect([p.two_stores, p.one_store].map((x) => saved(items, x))).toEqual([50, 40]); // the second: 2,00 - 1,50 and 3,00 - 3,10; the guess saves nothing
    // b alone: 5,30, or 5,60 with the guess at its dearest, against a 6,00
    expect(p.one_store).toMatchObject({ totalCents: 530, estimatedItems: 1, byStore: { b: [1, 2, 3] } });
  });
  test('at the same price the real one is taken', () => {
    const g = { guess: 100, low: 100, high: 100 };
    const p = plans(list({ a: g, b: 100 }, { a: g, b: 100 }, { a: g, b: 100 }), null);
    expect([p.per_item.estimatedItems, p.one_store.estimatedItems]).toEqual([0, 0]);
    expect(p.one_store.byStore).toEqual({ b: [1, 2, 3] });
  });
  test('it fills a gap that no shop of the plan can fill', () => {
    // product 4 is only at c, which is dear for the rest
    const g = { guess: 110, low: 100, high: 110 };
    const items = list({ a: 100, b: 300, c: 400 }, { a: 300, b: 100, c: 400 }, { a: 200, b: 200, c: 400 }, { a: g, b: { guess: 130, low: 100, high: 130 }, c: 100 });
    expect(plans(items, null).two_stores).toMatchObject({ totalCents: 510, estimatedItems: 1, notHere: [] });
    expect(plans(items, null).per_item).toMatchObject({ totalCents: 500, estimatedItems: 0 });
  });
});

describe('what two shops really save', () => {
  test('from € 2,00: € 1,99 is not offered', () => {
    expect(split(list({ a: 300, b: 500 }, { a: 500, b: 301 }))).toBeNull(); // 8,00 at a, 6,01 at both
    expect(split(list({ a: 300, b: 500 }, { a: 500, b: 300 }))).toBe(200);
  });
  test('a guess is never the saving: two shops look € 3,00 cheaper than a, and all of it is a\'s guessed product', () => {
    const items = list({ a: 300, b: 500 }, { a: 500, b: 700 }, { a: { guess: 400, low: 100, high: 400 }, b: 100 });
    const p = plans(items, null);
    expect([p.one_store.byStore, p.one_store.totalCents, p.two_stores.totalCents]).toEqual([{ a: [1, 2, 3] }, 1200, 900]);
    expect(splitSaving(items, p)).toBeNull();
  });
  test('it is the saving on the shop that is offered as the single one, though another shop could turn out cheaper', () => {
    // a costs 9,00 and something between 1,00 and 9,00; b costs 16,00 for certain, so b is the single shop, and going to both costs 10,00
    const items = list({ a: 300, b: 500, c: 500 }, { a: 300, b: 500, c: 500 }, { a: 300, b: 500, c: 500 }, { a: { guess: 300, low: 100, high: 900 }, b: 100, c: 900 });
    const p = plans(items, null);
    expect([p.one_store.byStore, p.one_store.totalCents, p.two_stores.totalCents]).toEqual([{ b: [1, 2, 3, 4] }, 1600, 1000]);
    expect(splitSaving(items, p)).toBe(600);
    expect(best(items)).toBeNull();
  });
  test('nor may a guess hide a loss: what is named is what is left when the guess turns out against it (S-20)', () => {
    // two shops buy product 3 at b; a's own price for it is a guess and can be as low as `low`
    const items = (low: number, b: number) => list({ a: 1000, b: 750 }, { a: 500, b: 1000 }, { a: { guess: 300, low, high: 400 }, b, c: low });
    expect(split(items(200, 400))).toBeNull(); // 2,50 saved, perhaps 2,00 lost
    expect(split(items(200, 240))).toBe(210); // 2,50 saved, 0,40 of it perhaps lost: 17,00 against 14,90
  });
  test('a cheaper product of the single shop that nobody judged yet comes off the saving (S-22)', () => {
    const items = (low: number) => list({ a: 300, b: 900 }, { a: { real: 800, low }, b: 300 });
    expect(split(items(800))).toBe(500);
    expect(split(items(550))).toBe(250);
    expect(split(items(499))).toBeNull();
  });
  test('what a plan saves on the usual shop is less what its guess can cost (S-20)', () => {
    // a is the usual shop: 14,00. b asks 9,00 for three products and its guess for the fourth is 2,29, at most 4,50
    const items = list({ a: 400, b: 300, c: 450 }, { a: 400, b: 300, c: 450 }, { a: 400, b: 300, c: 450 }, { a: 200, b: { guess: 229, low: 200, high: 450 }, c: 450 });
    const { one_store: one } = plans(items, 'a');
    expect([one.totalCents, one.estimatedItems, saved(items, one)]).toEqual([1129, 1, 50]); // 14,00 against 13,50
  });
  test('it is counted from the least the usual shop can ask (S-34)', () => {
    const one = (items: PlanItem[]) => { const { one_store: plan } = plans(items, 'a'); return { byStore: plan.byStore, saved: saved(items, plan) }; };
    const coffee = (a: Price) => one(list({ a, b: 549 }, { a: 1000, b: 1000 })).saved;
    expect([coffee(799), coffee({ real: 799, low: 499 })]).toEqual([250, -50]);
    // the usual shop is not known to have it: nothing saved where it is cheapest, a loss elsewhere, and a loss too when the usual shop may ask less
    const only = (usual: Record<string, Price>) => one(list({ b: 300, c: 280, ...usual }, { a: 1000, b: 900, c: 1000 }, { a: 1000, b: 900, c: 1000 }, { a: 1000, b: 900, c: 1000 }));
    expect(only({})).toEqual({ saved: 280, byStore: { b: [1, 2, 3, 4] } });
    expect(only({ a: { guess: 290, low: 200, high: 290 } }).saved).toBe(200);
  });
  test('two shops that have more, or other, products than one shop has: there is no saving to name', () => {
    expect(split(list({ a: 1000, b: 500 }, { a: 1000 }, { b: 1000 }))).toBeNull();
    expect(split(list({ a: 300, b: 300 }, { a: 300, b: 300 }))).toBeNull(); // one shop has it all for the same
  });
});

// ---- whatever the missing prices turn out to be -------------------------------------------------------------------------

/** A seeded generator (mulberry32): the same lists on every run. */
function random(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A made-up list: shops with a price level of their own, offers, products a shop lacks or has another product for, products nobody has. */
function anyList(next: () => number): { items: PlanItem[]; stores: string[] } {
  const stores = ['a', 'b', 'c', 'd'].slice(0, 2 + Math.floor(next() * 3));
  const level = new Map(stores.map((s) => [s, 0.8 + next() * 0.4]));
  const count = 1 + Math.floor(next() * 12);
  const found: EstimateItem[] = Array.from({ length: count }, (_, i) => {
    const real = new Map<string, { cents: number; normal: number }>();
    const blocked = new Set<string>();
    const base = 50 + Math.floor(next() * 1500);
    const nobody = next() < 0.05;
    for (const s of stores) {
      if (nobody || next() < 0.15) { if (next() < 0.25) blocked.add(s); continue; }
      const normal = Math.round(base * level.get(s)! * (0.9 + next() * 0.2));
      real.set(s, { normal, cents: next() < 0.2 ? Math.round(normal * (0.5 + next() * 0.5)) : normal });
    }
    return { itemId: i + 1, real, blocked };
  });
  const guesses = estimateMissing(found, stores);
  return {
    stores,
    items: found.map((f) => {
      const g = [...(guesses.get(f.itemId) ?? [])];
      // now and then a shop has a cheaper product that was not judged yet
      const unjudged = [...f.real].filter(() => next() < 0.03).map(([s, r]): [string, Limits] => [s, { low: Math.round(r.cents * (0.5 + next() * 0.5)), high: r.cents }]);
      return { itemId: f.itemId, perStore: new Map([...[...f.real].map(([s, r]): [string, number] => [s, r.cents]), ...g.map(([s, x]): [string, number] => [s, x.cents])]), estimated: new Set(g.map(([s]) => s)), limits: new Map<string, Limits>([...unjudged, ...g]) };
    }),
  };
}
const buyers = (p: Plan) => new Map(Object.entries(p.byStore).flatMap(([s, ids]) => ids.map((id): [number, string] => [id, s])));

test('whatever the missing prices turn out to be within their limits, the best shop is never dearer than another shop with the whole list, and a split and a plan save at least what is named', () => {
  const next = random(20261225);
  let named = 0, namedOnGuess = 0, splits = 0, splitsOnGuess = 0, savesOnGuess = 0;
  for (let n = 0; n < 4000; n++) {
    const { items, stores } = anyList(next);
    const priced = items.filter((i) => i.perStore.size > 0);
    const whole = stores.filter((s) => priced.length > 0 && priced.every((i) => i.perStore.has(s)));
    const p = plans(items, 'a');
    const totals = shopTotals(items);
    // the first row and "Best single shop" are one shop and one figure
    if (totals.length) expect([totals[0].totalCents, [totals[0].store]]).toEqual([p.one_store.totalCents, Object.keys(p.one_store.byStore)]);
    // a product is bought on a guess only where no shop of the plan has a real price for it
    for (const plan of [p.two_stores, p.per_item]) for (const [id, s] of buyers(plan)) {
      const it = items[id - 1];
      if (it.estimated!.has(s)) expect(Object.keys(plan.byStore).filter((x) => it.perStore.has(x) && !it.estimated!.has(x))).toEqual([]);
    }
    expect(p.per_item.estimatedItems).toBe(0);

    const top = totals.find((t) => t.best);
    const saving = splitSaving(items, p);
    if (top) { named++; if (top.estimated > 0) namedOnGuess++; expect(whole.length).toBeGreaterThan(1); expect(whole).toContain(top.store); expect(top).toBe(totals[0]); }
    if (saving != null) { splits++; if (items.some((i) => i.estimated!.size > 0)) splitsOnGuess++; expect(saving).toBeGreaterThanOrEqual(200); }
    const at = buyers(p.two_stores), alone = buyers(p.one_store);
    // `where` 0 is the lowest limit, 1 the highest; the two worst cases for each claim, then anything in between
    const price = (i: PlanItem, s: string, where: number) => { const g = i.limits!.get(s); return g ? Math.round(g.low + (g.high - g.low) * where) : i.perStore.get(s)!; };
    for (let k = 0; k < 4; k++) {
      const luck = new Map(items.flatMap((i) => stores.map((s): [string, number] => [`${i.itemId}${s}`, next()])));
      const cost = (s: string, i: PlanItem, worst: number) => price(i, s, k === 0 ? worst : luck.get(`${i.itemId}${s}`)!);
      if (top) for (const other of whole.filter((s) => s !== top.store)) {
        const mine = priced.reduce((a, i) => a + cost(top.store, i, 1), 0), theirs = priced.reduce((a, i) => a + cost(other, i, 0), 0);
        if (!(mine < theirs)) throw new Error(`list ${n}: ${top.store} costs ${mine}, ${other} ${theirs}`);
      }
      if (saving != null) {
        expect([...at.keys()].sort()).toEqual([...alone.keys()].sort()); // the same products
        const left = priced.reduce((a, i) => { const s = alone.get(i.itemId), b = at.get(i.itemId); return s === undefined || b === undefined || b === s ? a : a + cost(s, i, 0) - cost(b, i, 1); }, 0);
        if (left < saving) throw new Error(`list ${n}: two shops save ${left}, named is ${saving}`);
      }
      for (const kind of ['one_store', 'two_stores', 'per_item'] as const) {
        const plan = p[kind], said = saved(items, plan);
        if (plan.estimatedItems > 0 && said > 0) savesOnGuess++;
        // against the least the usual shop can ask; what it is not known to have would be bought where it is cheapest, or there after all
        const saves = [...buyers(plan)].reduce((a, [id, s]) => {
          const i = items[id - 1];
          if (s === 'a') return a;
          const pays = cost(s, i, 1), usual = i.perStore.has('a') ? cost('a', i, 0) : Infinity;
          if (i.perStore.has('a') && !i.estimated!.has('a')) return a + usual - pays;
          const real = [...i.perStore.keys()].filter((x) => !i.estimated!.has(x));
          const cheapest = real.includes(s) && real.every((x) => i.perStore.get(x)! >= i.perStore.get(s)!);
          return a + Math.min(usual - pays, cheapest ? 0 : Math.min(...real.map((x) => cost(x, i, 0))) - pays);
        }, 0);
        if (saves < said) throw new Error(`list ${n}: ${kind} saves ${saves}, named is ${said}`);
      }
    }
  }
  // the lists do put the claims to the test, with guesses and without
  expect(Object.entries({ named, namedOnGuess, splits, splitsOnGuess, savesOnGuess }).filter(([, count]) => count < 100)).toEqual([]);
});
