import { demoPriceModel } from '@/data/demo/listPrices';
import { buildPriceModel } from '../prices';
import type { Judged } from '../equivalence';
import { fakeQuote } from '@/integrations/prices/testing';
import { defaultPlan, oldPlanDay, plansCoincide } from '../planChoice';

const use = (...qs: ReturnType<typeof fakeQuote>[]): Judged[] => qs.map((quote) => ({ quote, verdict: 'use', yes: null }));

test('plans that differ: no note, the best two stores is the start', () => {
  const m = demoPriceModel('prices')!;
  expect(plansCoincide(m)).toBe(false);
  expect(defaultPlan(m, null)).toBe('two_stores');
});

// Screen/ListDetail-PlanOld: the day the shops were asked, once that is an earlier one. A receipt is always of an earlier day, a guess of no day, and the
// price file is made once a day, so yesterday's is today's.
test.each([
  ['asked today', [['lidl', '2026-09-23'], ['receipts', '2026-09-03']], null],
  ['asked yesterday', [['lidl', '2026-09-22'], ['checkjebon', '2026-09-12']], '2026-09-22'],
  ['one shop yesterday, the other today', [['lidl', '2026-09-22'], ['ah', '2026-09-23']], '2026-09-22'],
  ['only receipts and a guess', [['receipts', '2026-09-03'], ['estimate', '2026-09-03']], null],
  ['only the price file, of yesterday', [['checkjebon', '2026-09-22']], null],
  ['only the price file, of the day before', [['checkjebon', '2026-09-21'], ['receipts', '2026-09-03']], '2026-09-21'],
  ['no plan', [], null],
] as [string, [string, string][], string | null][])('a plan with prices %s', (_what, rows, day) => {
  const items = rows.map(([plannedSource, plannedDay]) => ({ plannedStore: 'lidl', plannedSource, plannedDay, paidCents: null }));
  expect(oldPlanDay(items, '2026-09-23')).toBe(day);
  expect(oldPlanDay(items, '2026-09-23', '2026-09-22')).toBe(day);
  // the price file has nothing newer than what a check of today found; a shop that was asked earlier can be asked again
  expect(oldPlanDay(items, '2026-09-23', '2026-09-23')).toBe(rows.some(([source]) => source === 'lidl') ? day : null);
  if (day) expect(oldPlanDay([{ ...items[0], paidCents: 100 }, ...items.slice(1)], '2026-09-23')).toBeNull(); // the shopping has begun
});

test('one store prices everything: the plans coincide and the single-store plan is the start; a chosen plan stays', () => {
  const m = buildPriceModel([{ id: 1, qty: 1 }, { id: 2, qty: 1 }], new Map([[1, use(fakeQuote('ah', 'melk', { priceCents: 100 }))], [2, use(fakeQuote('ah', 'brood', { priceCents: 200 }))]]), 'ah', '2026-09-19');
  expect(plansCoincide(m)).toBe(true);
  expect(defaultPlan(m, null)).toBe('one_store');
  expect(defaultPlan(m, 'per_item')).toBe('per_item');
});
