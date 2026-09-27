import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { categories, receiptItems, receipts } from '@/data/schema';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { cycleFor } from '@/engine/cycle';
import { merchantStats, receiptKindTotals } from '../leaks';

const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));

test('merchant stats count, total and median per merchant over variable debits in the cycle', async () => {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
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
