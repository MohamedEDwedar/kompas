import { storeRowView } from '../useStores';

const base = { key: 'k', name: 'X', categoryKey: null, sources: ['bank' as const] };

test('the row shows the all-time amount, and this period or a dash when there is none', () => {
  const v = storeRowView({ ...base, key: 'name:LIDL', name: 'Lidl', cycleCents: 0, yearCents: 1234, allCents: 1234, allCount: 1, count: 1, lastDate: '2026-06-01' }, 'en');
  expect([v.amount, v.periodAmount]).toEqual(['€12.34', '—']);
  expect(storeRowView({ ...base, cycleCents: 500, yearCents: 900, allCents: 900, allCount: 2, count: 2, lastDate: '2026-10-01' }, 'en').periodAmount).toBe('€5.00 this period');
});

test('a shop with only a refund shows no spending amount', () => {
  const v = storeRowView({ ...base, cycleCents: 0, yearCents: 0, allCents: 0, allCount: 0, count: 0, lastDate: '2026-06-01' }, 'en');
  expect(v.amount).toBe('—');
});
