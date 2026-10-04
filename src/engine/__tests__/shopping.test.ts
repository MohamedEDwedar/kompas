import { addDays } from '@/lib/dateMath';
import { periodFor, rhythmSuggestions } from '../shopping';

test('periods', () => {
  expect(periodFor('week', '2026-10-01')).toEqual({ startsOn: '2026-09-28', endsOn: '2026-10-04' });
  expect(periodFor('week', '2026-10-04')).toEqual({ startsOn: '2026-09-28', endsOn: '2026-10-04' }); // a Sunday ends its own week
  expect(periodFor('month', '2026-02-10')).toEqual({ startsOn: '2026-02-01', endsOn: '2026-02-28' });
  expect(periodFor('month', '2026-10-26')).toEqual({ startsOn: '2026-10-01', endsOn: '2026-10-31' }); // DST ends 25 Oct: whole days
  expect(periodFor('day', '2026-10-01')).toEqual({ startsOn: '2026-10-01', endsOn: '2026-10-01' });
  expect(periodFor('once', '2026-10-01')).toEqual({ startsOn: '2026-10-01', endsOn: '2026-10-01' });
});

const every9 = ['2026-08-01', '2026-08-10', '2026-08-19', '2026-08-28', '2026-09-06', '2026-09-15'];
test('rhythm: due at 0.8 of the interval, ranked, at least three purchase days', () => {
  expect(rhythmSuggestions([{ productId: 1, dates: every9 }], '2026-09-23', new Set())).toEqual([{ productId: 1, intervalDays: 9, daysSince: 8 }]); // 8 >= 7.2
  expect(rhythmSuggestions([{ productId: 1, dates: every9 }], '2026-09-20', new Set())).toEqual([]); // 5 < 7.2
  expect(rhythmSuggestions([{ productId: 2, dates: ['2026-09-01', '2026-09-10'] }], '2026-10-30', new Set())).toEqual([]); // two buys
  expect(rhythmSuggestions([{ productId: 1, dates: every9 }], '2026-09-23', new Set([1]))).toEqual([]); // already on the list
});
test('rhythm: at most 8, most overdue first', () => {
  // product i bought every 10 days, last bought i days before 2026-09-30 plus 8: all due, the longer ago the more overdue
  const inputs = Array.from({ length: 12 }, (_, i) => ({ productId: i + 1, dates: [addDays('2026-09-30', -(8 + i + 20)), addDays('2026-09-30', -(8 + i + 10)), addDays('2026-09-30', -(8 + i))] }));
  const out = rhythmSuggestions(inputs, '2026-09-30', new Set());
  expect(out).toHaveLength(8);
  expect(out.map((s) => s.productId)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);
});
