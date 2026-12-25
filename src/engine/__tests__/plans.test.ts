import { plans, savingOn, type Plan, type PlanItem } from '../plans';

const m = (o: Record<string, number>) => new Map(Object.entries(o));
const items = [
  { itemId: 1, perStore: m({ ah: 119, lidl: 99, jumbo: 129 }) },
  { itemId: 2, perStore: m({ ah: 300, lidl: 350 }) },
  { itemId: 3, perStore: m({ ah: 90, jumbo: 80 }) },
  { itemId: 4, perStore: m({}) },
];
const saved = (xs: PlanItem[], p: Plan) => savingOn('ah', xs, p.byStore);
test('plans: per item, one store, best pair, saving against the usual store, unpriced excluded equally', () => {
  const p = plans(items, 'ah');
  expect(p.per_item).toMatchObject({ totalCents: 479, priced: 3, unpriced: 1, notHere: [] });
  expect([p.per_item, p.one_store, p.two_stores].map((x) => saved(items, x))).toEqual([30, 0, 20]); // 99 + 300 + 80; baseline at ah 119 + 300 + 90 = 509
  expect(p.per_item.byStore).toEqual({ lidl: [1], ah: [2], jumbo: [3] });
  expect(p.one_store).toMatchObject({ totalCents: 509, priced: 3, unpriced: 1, notHere: [] }); // only ah prices items 1, 2 and 3
  expect(p.one_store.byStore).toEqual({ ah: [1, 2, 3] });
  expect(p.two_stores).toMatchObject({ totalCents: 489, notHere: [] }); // lidl for 1 (99), ah for 2 and 3 (300 + 90); ah+jumbo is 499
  expect(p.two_stores.byStore).toEqual({ lidl: [1], ah: [2, 3] });
});
test('ties go to the store that prices more items, then to the store id', () => {
  const tie = [{ itemId: 1, perStore: m({ lidl: 100, ah: 100 }) }];
  expect(plans(tie, null).one_store.byStore).toEqual({ ah: [1] });
});
test('when no store prices everything, the stores with the most items win and the rest are notHere; nothing priced is all zeros', () => {
  const split = [{ itemId: 1, perStore: m({ ah: 100 }) }, { itemId: 2, perStore: m({ lidl: 200 }) }];
  expect(plans(split, 'ah').one_store.notHere).toHaveLength(1);
  expect(plans([{ itemId: 9, perStore: m({}) }], 'ah').per_item).toMatchObject({ totalCents: 0, priced: 0, unpriced: 1 });
});
test('a single-store list gives two_stores equal to one_store; a usual store lacking an item uses the cheapest quote as baseline', () => {
  const one = [{ itemId: 1, perStore: m({ ah: 100 }) }, { itemId: 2, perStore: m({ ah: 50 }) }];
  const p = plans(one, 'ah');
  expect(p.two_stores).toEqual(p.one_store);
  const lacking = [{ itemId: 1, perStore: m({ lidl: 80, jumbo: 90 }) }];
  expect(saved(lacking, plans(lacking, 'ah').per_item)).toBe(0);
});

test('a tie never adds a stop: an item as cheap at the store the rest goes to is bought there (live check, 4 Oct)', () => {
  const items: PlanItem[] = [
    { itemId: 1, perStore: new Map([['jumbo', 82], ['ah', 82], ['lidl', 82]]) }, // halfvolle melk, the same price everywhere
    { itemId: 2, perStore: new Map([['jumbo', 169], ['lidl', 199]]) },
    { itemId: 3, perStore: new Map([['jumbo', 375], ['ah', 399]]) },
  ];
  const p = plans(items, 'lidl');
  for (const k of ['per_item', 'one_store', 'two_stores'] as const) {
    expect(p[k].totalCents).toBe(626);
    expect(Object.keys(p[k].byStore)).toEqual(['jumbo']);
  }
});
