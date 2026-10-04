import { demoPriceModel } from '@/data/demo/listPrices';
import { buildPriceModel } from '../prices';
import type { Judged } from '../equivalence';
import { fakeQuote } from '@/integrations/prices/testing';
import { defaultPlan, plansCoincide } from '../planChoice';

const use = (...qs: ReturnType<typeof fakeQuote>[]): Judged[] => qs.map((quote) => ({ quote, verdict: 'use', yes: null }));

test('plans that differ: no note, the best two stores is the start', () => {
  const m = demoPriceModel('prices')!;
  expect(plansCoincide(m)).toBe(false);
  expect(defaultPlan(m, null)).toBe('two_stores');
});

test('one store prices everything: the plans coincide and the single-store plan is the start; a chosen plan stays', () => {
  const m = buildPriceModel([{ id: 1, qty: 1 }, { id: 2, qty: 1 }], new Map([[1, use(fakeQuote('ah', 'melk', { priceCents: 100 }))], [2, use(fakeQuote('ah', 'brood', { priceCents: 200 }))]]), 'ah', '2026-09-19');
  expect(plansCoincide(m)).toBe(true);
  expect(defaultPlan(m, null)).toBe('one_store');
  expect(defaultPlan(m, 'per_item')).toBe('per_item');
});
