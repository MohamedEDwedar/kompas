import { setSetting } from '@/data/repos/settings';
import { storeDb } from '@/test-utils/storeFixture';
import { loadStoreDetail } from '../useStoreDetail';
import { storeRowView } from '../useStores';

// Final review I5: the shop page's Period filter on a real database (payday, named month, this, all, the label).
const NOW = new Date('2026-10-03T12:00:00');
async function lidl() {
  const s = await storeDb();
  await setSetting(s.db, 'payday', 24);
  await s.rule('name:LIDL', 'Lidl', 'boodschappen');
  await s.bank('name:LIDL', '2026-06-01', -1234);
  await s.bank('name:LIDL', '2026-09-30', -500);
  return s.db;
}

test('a named month sums its own days and is labelled by its name', async () => {
  const v = (await loadStoreDetail(await lidl(), 'name:LIDL', NOW, 'en', 'month:2026-06'))!;
  expect([v.periodAmount, v.periodLabel]).toEqual(['€12.34', 'June 2026']);
  expect(v.months.flatMap((m) => m.rows)).toHaveLength(1);
});

test('this period follows the payday (24 Sep to 23 Oct)', async () => {
  const v = (await loadStoreDetail(await lidl(), 'name:LIDL', NOW, 'en', 'this'))!;
  expect(v.periodAmount).toBe('€5.00');
  expect(v.months.flatMap((m) => m.rows)).toHaveLength(1);
});

test('everything sums both and is labelled Everything', async () => {
  const v = (await loadStoreDetail(await lidl(), 'name:LIDL', NOW, 'en', 'all'))!;
  expect([v.periodAmount, v.periodLabel]).toEqual(['€17.34', 'Everything']);
  expect(v.months.flatMap((m) => m.rows)).toHaveLength(2);
});

// Final review I6: the list row for a shop whose total is not a positive spend.
const base = { key: 'k', name: 'X', categoryKey: null, sources: ['bank' as const], cycleCents: 0, yearCents: 0, count: 0, lastDate: '2026-06-01' };
test('a negative or zero all-time total shows a dash, and the meta still counts the purchases', () => {
  expect(storeRowView({ ...base, allCents: -899, allCount: 0 }, 'en').amount).toBe('—');
  const spentThenRefunded = storeRowView({ ...base, allCents: 0, allCount: 2 }, 'en');
  expect(spentThenRefunded.amount).toBe('—');
  expect(spentThenRefunded.meta).toContain('2 purchases');
});
