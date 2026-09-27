import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { alerts, categories } from '@/data/schema';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { setSetting } from '@/data/repos/settings';
import { evaluateAlerts } from '../evaluateAlerts';

// Phone spec §12.2 `leak_summary`: mid-cycle, when the top leak is over € 75 — info, inbox only, once a cycle.
async function setup(visitCents: number) {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  await setSetting(db, 'payday', 24);
  const koffie = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'koffie')))[0].id;
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const days = ['2026-08-25', '2026-08-28', '2026-09-01', '2026-09-03', '2026-09-05', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11'];
  await insertTransactions(db, days.map((d, n) => ({ accountId: acc, bookingDate: d, amountCents: -visitCents, currency: 'EUR', descriptionRaw: 'COFFEE', merchantKey: 'name:COFFEE', displayName: 'Coffee Company', categoryId: koffie, source: 'camt' as const, dedupeHash: `v${n}`, needsReview: 0, createdAt: 't' })));
  return db;
}

const leakRows = async (db: Awaited<ReturnType<typeof setup>>) => db.select().from(alerts).where(eq(alerts.kind, 'leak_summary'));

test('before mid-cycle nothing; from mid-cycle the top leak over € 75 is one alert for the cycle', async () => {
  const db = await setup(900); // 9 × € 9 = € 81
  await evaluateAlerts(db, new Date('2026-09-02T10:00:00+02:00')); // day 10 of 31
  expect(await leakRows(db)).toEqual([]);
  await evaluateAlerts(db, new Date('2026-09-12T10:00:00+02:00')); // day 20 of 31
  const [a] = await leakRows(db);
  expect([a.dedupeKey, a.severity]).toEqual(['leak_summary:2026-08-24', 'info']);
  expect(JSON.parse(a.payloadJson)).toEqual({ label: 'Coffee Company', totalCents: 8100, count: 9, medianCents: 900, route: '/insights/leaks' });
  await evaluateAlerts(db, new Date('2026-09-13T10:00:00+02:00'));
  expect(await leakRows(db)).toHaveLength(1);
});

test('a top leak of € 75 or less raises nothing', async () => {
  const db = await setup(800); // 9 × € 8 = € 72
  await evaluateAlerts(db, new Date('2026-09-12T10:00:00+02:00'));
  expect(await leakRows(db)).toEqual([]);
});
