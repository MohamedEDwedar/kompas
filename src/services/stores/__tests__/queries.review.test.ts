import { CYCLE, NOW, TODAY, storeDb } from '@/test-utils/storeFixture';
import { listStores, storeDetail } from '../queries';
import { mergeStores, splitKeys } from '../manual';

// Final review I6 (store totals), M4 (inclusive period edges) and M8 (category after a split).
const O = { cycle: CYCLE, sort: 'spend' as const, query: '', today: TODAY };

test('a shop with only a refund is not in the list (nothing was spent there)', async () => {
  const { db, bank, rule } = await storeDb();
  await rule('name:ZARA', 'Zara', 'kleding');
  await bank('name:ZARA', '2026-09-10', 899);
  expect((await listStores(db, O)).map((r) => r.key)).not.toContain('name:ZARA');
});

test('spent then refunded: the shop stays, allCents 0 and allCount 1 (pinned: a refund is not a purchase)', async () => {
  const { db, bank, rule } = await storeDb();
  await rule('name:ZARA', 'Zara', 'kleding');
  await bank('name:ZARA', '2026-09-01', -899);
  await bank('name:ZARA', '2026-09-10', 899);
  const [r] = await listStores(db, O);
  expect([r.key, r.allCents, r.allCount]).toEqual(['name:ZARA', 0, 1]);
});

// allCount pinned as today's behaviour: a refund lowers allCents but is not counted as a purchase.
test('mixed sources add up: unlinked, linked pair, receipt only, refund', async () => {
  const { db, bank, rule, receipt } = await storeDb();
  await rule('name:LIDL', 'Lidl', 'boodschappen');
  await bank('name:LIDL', '2020-06-01', -1000);
  const tx = await bank('name:LIDL', '2026-09-12', -674);
  await receipt('Lidl', '2026-09-12', 674, { source: 'lidl', tx, lines: 2 });
  await receipt('Lidl', '2026-09-20', 420, { source: 'lidl', lines: 1 });
  await bank('name:LIDL', '2026-09-25', 100);
  const lidl = (await listStores(db, O)).find((r) => r.key === 'name:LIDL')!;
  expect(lidl.allCents).toBe(1000 + 674 + 420 - 100); // 1994
  expect(lidl.allCount).toBe(3); // unlinked spend, the linked pair (one), the receipt only; the refund is not counted
});

test('a purchase exactly on the period start and on its end is included; the days outside are not', async () => {
  const { db, bank, rule } = await storeDb();
  await rule('name:LIDL', 'Lidl', 'boodschappen');
  await bank('name:LIDL', '2026-05-31', -100);
  await bank('name:LIDL', '2026-06-01', -200);
  await bank('name:LIDL', '2026-06-30', -400);
  await bank('name:LIDL', '2026-07-01', -800);
  const d = await storeDetail(db, 'name:LIDL', { cycle: CYCLE, today: TODAY, period: { from: '2026-06-01', to: '2026-06-30' } });
  expect(d!.purchases.map((p) => p.date).sort()).toEqual(['2026-06-01', '2026-06-30']);
  expect(d!.periodCents).toBe(600);
});

test('split: the split-off key keeps the category it had and the parent keeps its own', async () => {
  const { db, bank, rule } = await storeDb();
  await rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await rule('name:AH XL', 'AH XL', 'verzorging');
  await bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await bank('name:AH XL', '2026-09-10', -1200);
  await mergeStores(db, 'name:AH XL', 'name:ALBERT HEIJN', NOW);
  expect(await splitKeys(db, 'name:ALBERT HEIJN', ['name:AH XL'], NOW)).toBe(1);
  const rows = await listStores(db, { ...O, sort: 'az' });
  expect(rows.map((r) => [r.key, r.categoryKey])).toEqual([['name:AH XL', 'verzorging'], ['name:ALBERT HEIJN', 'boodschappen']]);
});
