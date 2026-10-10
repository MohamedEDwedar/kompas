import { formatReview } from '../useReview';

// Phase 6b Task 8: the real week in the Weekoverzicht screen's shape (prototype 4-insights-settings.html s-review).
const figures = { variableThisWeekCents: 21800, weeklyShareCents: 25300, top3: [{ name: 'Albert Heijn', cents: 6700 }, { name: 'Thuisbezorgd', cents: 3100 }], upcoming: [{ label: 'Odido', date: '2026-09-15', amountCents: 2700 }], balanceAfterCents: 178540, cleanup: [{ kind: 'tx' as const, count: 4, link: '/money/transactions?review=1' }, { kind: 'wishes' as const, count: 1, link: '/plan/wishlist' }] };

test('range, this week against its share, top merchants, the next 7 days and what to tidy up', () => {
  const m = formatReview(figures, { weekStart: '2026-09-07', weekEnd: '2026-09-13' }, 'nl');
  expect(m.rangeLabel).toBe('7 – 13 sep');
  expect(m.variable.amountLabel).toBe('€ 218 van € 253');
  expect(m.top3Label).toBe('Top 3: Albert Heijn € 67, Thuisbezorgd € 31');
  expect(m.upcoming).toEqual([{ label: 'Odido, 15 sep', cents: 2700 }]);
  expect(m.balanceAfter).toEqual({ label: 'Saldo daarna', cents: 178540 });
  expect(m.narration).toBeNull(); // Phase 8 writes it
  expect(m.cleanup).toEqual([{ label: '4 transacties zonder categorie', link: '/money/transactions?review=1' }, { label: '1 wens te beslissen', link: '/plan/wishlist' }]);
  const en = formatReview(figures, { weekStart: '2026-09-07', weekEnd: '2026-09-13' }, 'en');
  expect([en.rangeLabel, en.upcoming[0].label]).toEqual(['7 – 13 Sep', 'Odido, 15 Sep']);
});

test('a quiet week: no top line, no balance without one', () => {
  const m = formatReview({ ...figures, top3: [], balanceAfterCents: null, cleanup: [] }, { weekStart: '2026-09-07', weekEnd: '2026-09-13' }, 'nl');
  expect([m.top3Label, m.balanceAfter, m.cleanup]).toEqual(['', null, []]);
});
