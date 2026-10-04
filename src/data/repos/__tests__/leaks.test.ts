import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, receiptItems, receipts } from '@/data/schema';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { cycleFor } from '@/engine/cycle';
import { leakInputs, merchantStats, receiptKindTotals } from '../leaks';
import { setSetting } from '../settings';
import { getLeaks } from '../analytics';

const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));

test('merchant stats count, total and median per merchant over variable debits in the cycle', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = async (k: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, k)))[0].id;
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const koffie = await cat('koffie');
  const row = (d: string, cents: number, key: string, h: string, categoryId: number) => ({ accountId: acc, bookingDate: d, amountCents: cents, currency: 'EUR', descriptionRaw: key, merchantKey: key, displayName: 'Coffee Company', categoryId, source: 'camt' as const, dedupeHash: h, needsReview: 0, createdAt: 't' });
  await insertTransactions(db, [row('2026-09-01', -420, 'name:COFFEE', 'a', koffie), row('2026-09-02', -380, 'name:COFFEE', 'b', koffie), row('2026-09-03', -500, 'name:COFFEE', 'c', koffie), row('2026-07-01', -999, 'name:COFFEE', 'd', koffie)]);
  expect(await merchantStats(db, cycle)).toEqual([{ merchantKey: 'name:COFFEE', label: 'Coffee Company', categoryKey: 'koffie', count: 3, totalCents: 1300, medianCents: 420 }]);
});

test('receipt kind totals over the cycle', async () => {
  const { db } = makeTestDb();
  const [r] = await db.insert(receipts).values({ source: 'photo', merchant: 'Jumbo', purchasedAt: '2026-09-05T10:00:00.000Z', totalCents: 2000, status: 'confirmed', createdAt: 't' } as any).returning({ id: receipts.id });
  await db.insert(receiptItems).values([
    { receiptId: r.id, name: 'Chips', lineTotalCents: 250, itemKind: 'snack' } as any,
    { receiptId: r.id, name: 'Cola', lineTotalCents: 180, itemKind: 'drink' } as any,
    { receiptId: r.id, name: 'Brood', lineTotalCents: 300, itemKind: 'staple' } as any,
  ]);
  expect(await receiptKindTotals(db, cycle)).toEqual([{ kind: 'drink', totalCents: 180, receipts: 1 }, { kind: 'snack', totalCents: 250, receipts: 1 }]);
});

// §11.10 on real data: Insights → Lekken and the mid-cycle alert read the same computation.
test('outside demo getLeaks gives this cycle\'s leaks with their last six cycles, oldest first', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const koffie = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'koffie')))[0].id;
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const visit = (d: string, cents: number) => ({ accountId: acc, bookingDate: d, amountCents: -cents, currency: 'EUR', descriptionRaw: 'COFFEE', merchantKey: 'name:COFFEE', displayName: 'Coffee Company', categoryId: koffie, source: 'camt' as const, dedupeHash: `v${n++}`, needsReview: 0, createdAt: 't' });
  // This cycle (24 aug – 23 sep): 4 visits; the one before (24 jul – 23 aug): 3; earlier: none.
  await insertTransactions(db, [visit('2026-08-25', 420), visit('2026-09-01', 380), visit('2026-09-05', 500), visit('2026-09-10', 400), visit('2026-07-30', 420), visit('2026-08-02', 420), visit('2026-08-10', 420)]);
  expect(await getLeaks(db, cycle, false)).toEqual([
    { key: 'name:COFFEE', kind: 'merchant', name: 'Coffee Company', visits: 4, medianCents: 410, totalCents: 1700, series: [0, 0, 0, 0, 1260, 1700] },
  ]);
  expect(await getLeaks(db, cycle, true)).toHaveLength(5); // demo keeps its own list
});

// Q6: a leak's earlier bars are what was spent there, not "0 unless it qualified as a leak that cycle".
test('the series shows the spend in an earlier cycle where the merchant did not yet qualify', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'boodschappen')))[0].id;
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const visit = (d: string, cents: number) => ({ accountId: acc, bookingDate: d, amountCents: -cents, currency: 'EUR', descriptionRaw: 'KIOSK', merchantKey: 'name:KIOSK', displayName: 'Kiosk', categoryId: cat, source: 'camt' as const, dedupeHash: `k${n++}`, needsReview: 0, createdAt: 't' });
  // this cycle (24 aug - 23 sep): six small visits make it a leak; the cycle before: only five (under the six-visit rule)
  await insertTransactions(db, [...['2026-08-25', '2026-08-28', '2026-09-01', '2026-09-05', '2026-09-08', '2026-09-12'].map((d) => visit(d, 500)), ...['2026-07-25', '2026-07-28', '2026-08-01', '2026-08-05', '2026-08-08'].map((d) => visit(d, 400))]);
  const [kiosk] = await getLeaks(db, cycle, false);
  expect(kiosk.series.at(-2)).toBe(2000);
  expect(kiosk.series.at(-1)).toBe(3000);
});

// Q2: the leak history snaps to the salary's real dates like the current cycle does.
test('leakInputs: salary dates move the cycle edges the series are cut on', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const koffie = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'koffie')))[0].id;
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const visit = (d: string) => ({ accountId: acc, bookingDate: d, amountCents: -420, currency: 'EUR', descriptionRaw: 'COFFEE', merchantKey: 'name:COFFEE', displayName: 'Coffee Company', categoryId: koffie, source: 'camt' as const, dedupeHash: `q${n++}`, needsReview: 0, createdAt: 't' });
  // The August salary came on the 21st: the cycle starts then, so the 22 Aug visit is in it, not in the cycle before.
  await insertTransactions(db, ['2026-07-30', '2026-08-02', '2026-08-10', '2026-08-22', '2026-09-01', '2026-09-05'].map(visit));
  const dates = ['2026-08-21'];
  const now = new Date('2026-09-13T12:00:00+02:00');
  const snapped = cycleFor(24, now, dates);
  expect(snapped.start).toBe('2026-08-21');
  const [l] = await leakInputs(db, 24, snapped, dates);
  expect(l.series.at(-1)).toBe(3 * 420);
  expect(l.series.at(-2)).toBe(3 * 420);
  const [unsnapped] = await leakInputs(db, 24, snapped, []);
  expect(unsnapped.series.at(-2)).toBe(4 * 420); // the old edge (23 Aug) would take the 22 Aug visit into the earlier cycle
});
