import { demoCheck, demoPriceModel } from '@/data/demo/listPrices';
import { defaultPlan } from '../planChoice';

// Clarity C11 step 8: the demo's quotes go through the same model as real ones and land on the figures of the frames (UI spec 5.58).
const shops = (state: string) => demoPriceModel(state)!.totals.map((t) => [t.store, t.totalCents, t.estimated, t.missing, t.best]);
const asked = (state: string) => [...demoPriceModel(state)!.items].flatMap(([id, x]) => x.asks.map((a) => [id, a.quote.store, a.quote.title, a.cents]));
const AH = ['ah', 4195, 0, 0, false], LIDL = ['lidl', 3446, 0, 1, false];

test('prices: Jumbo with its one guess is the cheapest found, two shops are cheaper', () => {
  const m = demoPriceModel('prices')!;
  expect(shops('prices')).toEqual([['jumbo', 4070, 1, 0, true], AH, LIDL]);
  expect(m.cheaper).toEqual({ split: true, plans: { two_stores: true, per_item: true, one_store: false } }); // 1,25 on the usual shop is no word
  expect([m.usual, m.plans.two_stores.totalCents, m.plans.per_item.totalCents, m.plans.one_store.totalCents, m.plans.one_store.estimatedItems]).toEqual(['ah', 3493, 3463, 4070, 1]);
  expect(Object.keys(m.plans.two_stores.byStore).sort()).toEqual(['ah', 'lidl']);
  for (const p of Object.values(m.plans)) expect([p.priced, p.unpriced, p.notHere]).toEqual([11, 1, []]);
  expect(asked('prices')).toEqual([]);
});

test('its items: the offer applied and two sources that agree, two that differ, a guess that never leads, receipts, and one without a price', () => {
  const m = demoPriceModel('prices')!;
  expect(m.items.get(4)).toMatchObject({ named: true, best: { store: 'ah', cents: 487, state: 'confirmed', offerApplied: true } });
  expect(m.items.get(4)!.alternatives.map((q) => [q.store, q.title])).toEqual([['lidl', 'Kipfilet 500 g']]);
  expect([...m.items].filter(([, x]) => !x.named).map(([id]) => id)).toEqual([12]); // every other one has a cheapest shop
  expect(m.items.get(5)!.lines.find((l) => l.store === 'ah')).toMatchObject({ cents: 289, state: 'differs', chosen: { kind: 'app' } });
  expect(m.items.get(3)!.lines.map((l) => [l.store, l.cents, l.estimated ?? false])).toEqual([['lidl', 135, false], ['jumbo', 152, true], ['ah', 159, false]]);
  expect(m.items.get(7)!.best).toMatchObject({ store: 'lidl', cents: 300, offerApplied: true }); // 2 for € 3
  expect(m.items.get(8)!.best).toMatchObject({ cents: 1049, offerApplied: false }); // the second at half price needs two
  expect(m.items.get(1)!.best).toMatchObject({ store: 'lidl', chosen: { kind: 'receipt', fetchedAt: '2026-09-03' } });
  expect(m.items.get(12)!.best).toBeNull();
});

test('the other frames: none can be named, a shop did not answer, the list changed, no AI key', () => {
  expect(shops('prices-unsure')).toEqual([['jumbo', 4070, 1, 0, false], AH, LIDL]);
  expect([demoPriceModel('prices-unsure')!.cheaper.split, asked('prices-unsure')]).toEqual([false, [[9, 'lidl', 'Troebel appelsap 1 L', 99]]]);
  expect(shops('prices-noanswer')).toEqual([AH, LIDL, ['jumbo', 3918, 0, 1, false]]);
  expect(demoCheck('prices-noanswer')!.failed.map((f) => f.store)).toEqual(['jumbo']);
  expect(shops('prices-changed')).toEqual([['jumbo', 4070, 1, 0, false], AH, LIDL]);
  expect(demoPriceModel('prices-changed')!.items.size).toBe(13);
  const nokey = demoPriceModel('prices-nokey')!;
  expect([nokey.totals.length, nokey.plans[defaultPlan(nokey, null)].totalCents]).toEqual([1, 1498]);
  expect([...nokey.items].filter(([, x]) => !x.best).map(([id, x]) => [id, x.asks.length > 0])).toEqual([[4, true], [7, true], [8, true], [9, true], [12, false]]);
});

test('the item with two answers: one product counts and is the cheapest, the other is left out, and both can be changed', () => {
  const it = demoPriceModel('prices-answered')!.items.get(9)!;
  expect([it.best?.store, it.best?.cents, it.named, it.asks]).toEqual(['lidl', 99, true, []]);
  expect(it.answered.map((a) => [a.quote.store, a.quote.title, a.cents, a.yes])).toEqual([['ah', 'Appeldrank 1 L', 89, false], ['lidl', 'Troebel appelsap 1 L', 99, true]]);
});

test('every frame but the one without a key offers the two shops first, and only the first one names anything', () => {
  for (const state of ['prices', 'prices-unsure', 'prices-noanswer', 'prices-changed', 'offline', 'plan', 'plan-old']) {
    const m = demoPriceModel(state)!;
    expect([state, defaultPlan(m, null), m.plans.two_stores.totalCents]).toEqual([state, 'two_stores', 3493]);
  }
  for (const state of ['prices-unsure', 'prices-noanswer', 'prices-changed', 'prices-nokey']) expect([state, demoPriceModel(state)!.totals.some((t) => t.best), demoPriceModel(state)!.cheaper.split]).toEqual([state, false, false]);
  expect(demoPriceModel(null)).toBeNull();
});
