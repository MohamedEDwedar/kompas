import { crossCheck } from '../crossCheck';
import type { Quote } from '../priceTypes';

const quote = (kind: 'app' | 'file', priceCents: number, fetchedAt: string): Quote => ({ store: 'ah', title: 'm', sizeNorm: 1, unit: 'l', priceCents, unitPriceCents: priceCents, kind, sourceId: kind, fetchedAt });
test('Review Focus 3: the app price wins over the day-old file and the item is flagged as differing', () => {
  const r = crossCheck([quote('file', 139, '2026-10-03T05:00:00Z'), quote('app', 119, '2026-10-04T08:00:00Z')])!;
  expect(r.chosen.priceCents).toBe(119); expect(r.state).toBe('differs');
});
test('within one cent from two sources is confirmed; one source is single; none is null', () => {
  expect(crossCheck([quote('app', 119, 'a'), quote('file', 120, 'b')])!.state).toBe('confirmed');
  expect(crossCheck([quote('app', 119, 'a')])!.state).toBe('single');
  expect(crossCheck([])).toBeNull();
});
test('ties between same-kind quotes go to the newest fetch; two quotes from one source are single', () => {
  const a = { ...quote('file', 100, '2026-10-01'), sourceId: 's1' }, b = { ...quote('file', 150, '2026-10-02'), sourceId: 's2' };
  expect(crossCheck([a, b])!.chosen.priceCents).toBe(150);
  expect(crossCheck([a, { ...a, priceCents: 105 }])!.state).toBe('single');
});
