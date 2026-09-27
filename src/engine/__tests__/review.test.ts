import { buildWeeklyReview, isoWeek, reviewDue, weekBounds } from '../review';

// Phase 6b Task 8 (§15.6): the Sunday review's week, its due rule and its figures. Dates are Amsterdam days.
test('week bounds Monday–Sunday', () => {
  expect(weekBounds('2026-09-13')).toEqual({ weekStart: '2026-09-07', weekEnd: '2026-09-13' });
  expect(weekBounds('2026-09-07')).toEqual({ weekStart: '2026-09-07', weekEnd: '2026-09-13' });
});

test('ISO week, and due on Sunday until done that week', () => {
  expect(isoWeek('2026-09-13')).toBe('2026-W37');
  expect(isoWeek('2027-01-01')).toBe('2026-W53');
  expect(reviewDue('2026-09-13', null)).toBe(true); // Sunday
  expect(reviewDue('2026-09-12', null)).toBe(false); // Saturday
  expect(reviewDue('2026-09-13', '2026-W37')).toBe(false);
  expect(reviewDue('2026-09-13', '2026-W36')).toBe(true);
});

test('figures: weekly share of the limits, balance after the next 7 days, tidy-up rows only when there is something', () => {
  const m = buildWeeklyReview({ variableThisWeekCents: 21800, limitsCents: 112000, cycleDays: 31, topMerchants: [{ name: 'Albert Heijn', cents: 6700 }, { name: 'Coolblue', cents: 4500 }, { name: 'Thuisbezorgd', cents: 3100 }, { name: 'Bakker', cents: 900 }], upcoming: [{ label: 'Odido', date: '2026-09-15', amountCents: 2700 }], balanceCents: 181240, housekeeping: { needsReviewTx: 4, needsReviewReceipts: 0, firstReceiptId: null, candidates: 2, wishesToDecide: 1 } });
  expect(m.weeklyShareCents).toBe(25290); // 112000 × 7 / 31
  expect(m.top3.map((r) => r.name)).toEqual(['Albert Heijn', 'Coolblue', 'Thuisbezorgd']);
  expect(m.balanceAfterCents).toBe(178540);
  expect(m.cleanup).toEqual([{ kind: 'tx', count: 4, link: '/transactions?review=1' }, { kind: 'candidates', count: 2, link: '/plan/confirm' }, { kind: 'wishes', count: 1, link: '/plan/wishlist' }]);
  expect(buildWeeklyReview({ variableThisWeekCents: 0, limitsCents: 0, cycleDays: 31, topMerchants: [], upcoming: [], balanceCents: null, housekeeping: { needsReviewTx: 0, needsReviewReceipts: 1, firstReceiptId: 7, candidates: 0, wishesToDecide: 0 } }).cleanup).toEqual([{ kind: 'receipts', count: 1, link: '/scan/review/7' }]);
});
