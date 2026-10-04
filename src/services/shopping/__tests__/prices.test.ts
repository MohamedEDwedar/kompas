import { demoPriceModel } from '@/data/demo/listPrices';
import { buildPriceModel } from '../prices';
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
  test('items without a counted price are in no plan and counted as unpriced', () => {
    const m = buildPriceModel([{ id: 1, qty: 1 }, { id: 2, qty: 1 }], new Map([[1, use(fakeQuote('ah', 'a'))], [2, [{ quote: fakeQuote('ah', 'b'), verdict: 'alternative', yes: 0.6 }]]]), null, NOW);
    expect(m.plans.two_stores).toMatchObject({ priced: 1, unpriced: 1, totalCents: 100, savingCents: null });
    expect(m.items.get(2)).toMatchObject({ best: null });
    expect(m.items.get(2)!.alternatives).toHaveLength(1);
  });
});
