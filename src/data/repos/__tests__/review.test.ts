import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, categories, commitments, cycles, transactions } from '@/data/schema';
import { insertTransactions, upsertAccount } from '../import';
import { setSetting, getSetting } from '../settings';
import { addWish } from '../wishlist';
import { markReviewCompleted, reviewInputFor } from '../review';

// Phase 6b Task 8 (§15.6): the week's figures from the database, and "Klaar".
const SUNDAY = new Date('2026-09-13T17:00:00+02:00');

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const id = async (key: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const row = (date: string, cents: number, hash: string) => ({ accountId: acc, bookingDate: date, amountCents: cents, currency: 'EUR', descriptionRaw: hash, merchantKey: '', source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't' });
  const { inserted } = await insertTransactions(db, [row('2026-09-08', -6700, 'ah'), row('2026-09-10', -3100, 'tb'), row('2026-09-05', -9900, 'old'), row('2026-09-12', -1500, 'x')]);
  const set = (i: number, key: number, name: string, review = 0) => db.update(transactions).set({ categoryId: key, displayName: name, needsReview: review }).where(eq(transactions.id, inserted[i]));
  await set(0, await id('boodschappen'), 'Albert Heijn');
  await set(1, await id('uiteten'), 'Thuisbezorgd');
  await set(2, await id('boodschappen'), 'Albert Heijn');
  await set(3, await id('overig'), 'Onbekend', 1);
  await db.insert(commitments).values({ label: 'Odido', amountCents: 2700, cadence: 'monthly', dueDay: 15, categoryId: await id('boodschappen'), confirmed: 1 });
  await addWish(db, { label: 'Sneakers', amountCents: 8000 }, new Date('2026-09-01T10:00:00+02:00'));
  return db;
}

test('this week\'s variable spend and top merchants, fixed costs in the next 7 days, and what to tidy up', async () => {
  const db = await setup();
  const i = await reviewInputFor(db, SUNDAY);
  expect(i.variableThisWeekCents).toBe(11300); // 6700 + 3100 + 1500; 5 Sep is last week
  expect(i.topMerchants[0]).toEqual({ name: 'Albert Heijn', cents: 6700 });
  expect(i.upcoming).toEqual([{ label: 'Odido', date: '2026-09-15', amountCents: 2700 }]);
  expect(i.housekeeping).toMatchObject({ needsReviewTx: 1, wishesToDecide: 1 });
  expect(i.cycleDays).toBe(31);
});

test('"Klaar" marks this ISO week done and keeps the note on the cycle', async () => {
  const db = await setup();
  await db.insert(cycles).values({ startDate: '2026-08-24', endDate: '2026-09-23', expectedIncomeCents: 0 });
  await markReviewCompleted(db, SUNDAY, 'Verjaardag gevierd');
  await markReviewCompleted(db, SUNDAY, 'Fiets gerepareerd');
  expect(await getSetting(db, 'review.completedWeek')).toBe('2026-W37');
  expect((await db.select({ note: cycles.note }).from(cycles))[0].note).toBe('Verjaardag gevierd\nFiets gerepareerd');
});

test('"Klaar" also closes this week\'s weekly_review reminder, so its notification is not scheduled', async () => {
  const db = await setup();
  await db.insert(alerts).values({ kind: 'weekly_review', severity: 'info', dedupeKey: 'weekly_review:2026-09-13', payloadJson: '{}', createdAt: SUNDAY.toISOString(), scheduledFor: '2026-09-13T18:00:00' });
  await markReviewCompleted(db, SUNDAY, null);
  expect((await db.select().from(alerts))[0].acknowledgedAt).not.toBeNull();
});

// Q10: the three writes land together or not at all, so a failed note leaves the week open to try again.
test('"Klaar" writes nothing when the note cannot be saved', async () => {
  const db = await setup();
  await db.insert(cycles).values({ startDate: '2026-08-24', endDate: '2026-09-23', expectedIncomeCents: 0 });
  await db.insert(alerts).values({ kind: 'weekly_review', severity: 'info', dedupeKey: 'weekly_review:2026-09-13', payloadJson: '{}', createdAt: SUNDAY.toISOString(), scheduledFor: '2026-09-13T18:00:00' });
  await db.run(sql`create trigger no_note before update on cycles begin select raise(abort, 'disk full'); end`);
  await expect(markReviewCompleted(db, SUNDAY, 'Fiets gerepareerd')).rejects.toThrow();
  expect(await getSetting(db, 'review.completedWeek')).toBeNull();
  expect((await db.select().from(alerts))[0].acknowledgedAt).toBeNull();
});
