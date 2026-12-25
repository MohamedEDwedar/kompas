import { estimateMissing, type EstimateItem } from '../estimate';

// Clarity C11 step 4: what a shop asks for a product it was not found at. Amounts are cents; [with the offer, without it] when they differ.
const item = (itemId: number, real: Record<string, number | [number, number]>, blocked: string[] = []): EstimateItem =>
  ({ itemId, real: new Map(Object.entries(real).map(([s, c]) => [s, typeof c === 'number' ? { cents: c, normal: c } : { cents: c[0], normal: c[1] }])), blocked: new Set(blocked) });
const stores = ['s1', 's2', 's3'];
const flat = (m: ReturnType<typeof estimateMissing>) => [...m].flatMap(([id, per]) => [...per].map(([s, g]) => [id, s, g.cents]));

test('a missing price is the average of the others times the shop\'s price level, and is taken to lie between the cheapest and the dearest of them', () => {
  // s3 asks 6/7 of the others' average every time: (400 + 440) / 2 x 6/7 = 360
  const items = [item(1, { s1: 100, s2: 110, s3: 90 }), item(2, { s1: 200, s2: 220, s3: 180 }), item(3, { s1: 300, s2: 330, s3: 270 }), item(4, { s1: 400, s2: 440 })];
  expect(estimateMissing(items, stores)).toEqual(new Map([[4, new Map([['s3', { cents: 360, low: 360, high: 440 }]])]]));
});

test('the demo list: one guess, and none where the shop has another product', () => {
  const items = [
    item(1, { ah: 189, lidl: 169, jumbo: 189 }), item(2, { ah: 179, lidl: 149, jumbo: 169 }), item(3, { ah: 159, lidl: 135 }), item(4, { ah: [487, 649], lidl: 599, jumbo: 629 }),
    item(5, { ah: 289, lidl: 249, jumbo: 279 }), item(6, { ah: 248, lidl: 198, jumbo: 230 }), item(7, { ah: 400, lidl: [300, 338], jumbo: 350 }), item(8, { ah: 1297, lidl: 1049, jumbo: 1235 }),
    item(9, { ah: 159, jumbo: 129 }, ['lidl']), item(10, { ah: 499, lidl: 379, jumbo: 459 }), item(11, { ah: 289, lidl: 219, jumbo: 249 }), item(12, {}),
  ];
  expect(estimateMissing(items, ['ah', 'jumbo', 'lidl'])).toEqual(new Map([[3, new Map([['jumbo', { cents: 152, low: 135, high: 159 }]])]]));
});

test('this week\'s offers are in no guess: it is made from normal prices, and its limits take both', () => {
  // s1 sells product 4 at half price (200 instead of 400): the guess for s3 is (400 + 420) / 2 x 6/7 = 351, not (200 + 420) / 2 x 6/7 = 266
  const items = [item(1, { s1: 100, s2: 110, s3: 90 }), item(2, { s1: 200, s2: 220, s3: 180 }), item(3, { s1: 300, s2: 330, s3: 270 }), item(4, { s1: [200, 400], s2: 420 })];
  expect(estimateMissing(items, stores).get(4)?.get('s3')).toEqual({ cents: 351, low: 200, high: 420 });
});

test('a shop is guessed for only when it has 70 % of the list, at least three products; what no shop has counts as missing too', () => {
  const ten = (have: number, known = 10) => Array.from({ length: 10 }, (_, i) => item(i + 1, i >= known ? {} : i < have ? { s1: 100, s2: 100 } : { s1: 100 }));
  expect(flat(estimateMissing(ten(7), ['s1', 's2']))).toEqual([[8, 's2', 100], [9, 's2', 100], [10, 's2', 100]]);
  expect(estimateMissing(ten(6), ['s1', 's2']).size).toBe(0);
  expect(estimateMissing(ten(6, 7), ['s1', 's2']).size).toBe(0); // 6 of the 7 known, but 6 of the 10 on the list
  const few = [item(1, { s1: 100, s2: 110 }), item(2, { s1: 200, s2: 220, s3: 180 }), item(3, { s1: 300, s2: 330, s3: 270 })];
  expect(estimateMissing(few, stores).size).toBe(0); // two products say little about a shop
});

test('the price level needs three products to compare, and stays between 0,6 and 1,4', () => {
  // s2 asks half of s1 for the two they share: too little to go by, so its guess is the other price as it is
  const two = [item(1, { s1: 100 }), item(2, { s1: 100, s2: 50 }), item(3, { s1: 100, s2: 50 }), item(4, { s2: 50 }), item(5, { s2: 50 })];
  expect(estimateMissing(two, ['s1', 's2']).get(1)?.get('s2')).toEqual({ cents: 100, low: 60, high: 140 });
  const dear = [item(1, { s1: 100, s2: 300 }), item(2, { s1: 100, s2: 300 }), item(3, { s1: 100, s2: 300 }), item(4, { s1: 100 })];
  expect(estimateMissing(dear, ['s1', 's2']).get(4)?.get('s2')).toEqual({ cents: 140, low: 60, high: 140 }); // 3 times as dear, held at 1,4
  const cheap = [item(1, { s1: 100, s2: 30 }), item(2, { s1: 100, s2: 30 }), item(3, { s1: 100, s2: 30 }), item(4, { s1: 100 })];
  expect(estimateMissing(cheap, ['s1', 's2']).get(4)?.get('s2')).toEqual({ cents: 60, low: 60, high: 140 });
});

test('with one other price to go by it lies between 0,6 and 1,4 times that price (S-19), its offer at the bottom and its normal price at the top', () => {
  const same = [item(1, { s1: 100, s2: 100 }), item(2, { s1: 100, s2: 100 }), item(3, { s1: 100, s2: 100 })];
  expect(estimateMissing([...same, item(4, { s1: 1000 })], ['s1', 's2']).get(4)?.get('s2')).toEqual({ cents: 1000, low: 600, high: 1400 });
  expect(estimateMissing([...same, item(4, { s1: [500, 1000] })], ['s1', 's2']).get(4)?.get('s2')).toEqual({ cents: 1000, low: 300, high: 1400 });
});

test('a price of which the size is not known can be half or twice as much for the same amount (S-35), and so can the guess', () => {
  const same = [1, 2, 3].map((id) => item(id, { s1: 100, s2: 100, s3: 100 }));
  const unsure: EstimateItem = { itemId: 4, real: new Map([['s1', { cents: 200, normal: 200 }], ['s3', { cents: 300, normal: 300, unsure: 2 }]]) };
  const g = estimateMissing([...same, unsure], ['s1', 's2', 's3']).get(4)!.get('s2')!;
  expect(g).toEqual({ cents: 250, low: 150, high: 600 });
  const alone: EstimateItem = { itemId: 4, real: new Map([['s1', { cents: 1000, normal: 1000, unsure: 2 }]]) };
  expect(estimateMissing([...same, alone], ['s1', 's2']).get(4)?.get('s2')).toEqual({ cents: 1000, low: 300, high: 2800 });
  const anything: EstimateItem = { itemId: 4, real: new Map([['s1', { cents: 200, normal: 200 }], ['s3', { cents: 300, normal: 300, unsure: Infinity }]]) };
  expect(estimateMissing([...same, anything], ['s1', 's2', 's3']).get(4)!.get('s2')).toEqual({ cents: 250, low: 0, high: Infinity }); // S-68
});
