import { plans } from '../plans';

const m = (o: Record<string, number>) => new Map(Object.entries(o));
const items = [
  { itemId: 1, perStore: m({ ah: 119, lidl: 99, jumbo: 129 }) },
  { itemId: 2, perStore: m({ ah: 300, lidl: 350 }) },
  { itemId: 3, perStore: m({ ah: 90, jumbo: 80 }) },
  { itemId: 4, perStore: m({}) },
];
test('plans: per item, one store, best pair, saving against the usual store, unpriced excluded equally', () => {
  const p = plans(items, 'ah');
  expect(p.per_item).toMatchObject({ totalCents: 479, priced: 3, unpriced: 1, savingCents: 30, notHere: [] }); // 99 + 300 + 80; baseline at ah 119 + 300 + 90 = 509
  expect(p.per_item.byStore).toEqual({ lidl: [1], ah: [2], jumbo: [3] });
  expect(p.one_store).toMatchObject({ totalCents: 509, priced: 3, unpriced: 1, savingCents: 0, notHere: [] }); // only ah prices items 1, 2 and 3
  expect(p.one_store.byStore).toEqual({ ah: [1, 2, 3] });
  expect(p.two_stores).toMatchObject({ totalCents: 489, savingCents: 20, notHere: [] }); // lidl for 1 (99), ah for 2 and 3 (300 + 90); ah+jumbo is 499
  expect(p.two_stores.byStore).toEqual({ lidl: [1], ah: [2, 3] });
});
test('ties go to the store that prices more items, then to the store id; no usual store means no saving', () => {
  const tie = [{ itemId: 1, perStore: m({ lidl: 100, ah: 100 }) }];
  expect(plans(tie, null).one_store.byStore).toEqual({ ah: [1] });
  expect(plans(tie, null).one_store.savingCents).toBeNull();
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
  expect(plans([{ itemId: 1, perStore: m({ lidl: 80, jumbo: 90 }) }], 'ah').per_item.savingCents).toBe(0);
});
