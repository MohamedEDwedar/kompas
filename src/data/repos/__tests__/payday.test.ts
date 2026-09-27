import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, goals, incomeSources, transactions } from '@/data/schema';
import { insertTransactions, upsertAccount } from '../import';
import { setSetting } from '../settings';
import { saveNudgeFor } from '../payday';

// Phase 6b Task 7: the payday banner's inputs from the database.
const cycle = { start: '2026-08-24', end: '2026-09-23', days: 31, left: 30, nextPayday: '2026-09-24' } as Parameters<typeof saveNudgeFor>[1];
const NOW = new Date('2026-08-25T10:00:00+02:00');

async function setup() {
  const { db } = makeTestDb();
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await upsertAccount(db, { iban: 'NL00ABNA0000005678', provider: 'camt', currency: 'EUR' });
  await db.update(accounts).set({ role: 'savings' }).where(eq(accounts.iban, 'NL00ABNA0000005678'));
  const [src] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1 } as typeof incomeSources.$inferInsert).returning({ id: incomeSources.id });
  await db.insert(goals).values({ label: 'Buffer', targetCents: 300000, monthlyContributionCents: 25000, isBuffer: 1 });
  const row = (cents: number, hash: string, extra = {}) => ({ accountId: acc, bookingDate: '2026-08-24', amountCents: cents, currency: 'EUR', descriptionRaw: hash, merchantKey: '', source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't', ...extra });
  const { inserted } = await insertTransactions(db, [row(330000, 'salary')]);
  await db.update(transactions).set({ incomeSourceId: src.id }).where(eq(transactions.id, inserted[0]));
  return { db, row };
}

test('salary booked, nothing moved yet → set aside the Buffer\'s monthly amount, standing order the day after payday', async () => {
  const { db } = await setup();
  expect(await saveNudgeFor(db, cycle, NOW, 24)).toEqual({ cents: 25000, goal: 'Buffer', standingDay: 25 });
});

test('a transfer to the savings account or "Gedaan" this cycle ends it', async () => {
  const { db, row } = await setup();
  await setSetting(db, 'paydayBannerDismissed', '2026-08-24');
  expect(await saveNudgeFor(db, cycle, NOW, 24)).toBeNull();
  await setSetting(db, 'paydayBannerDismissed', '2026-07-24');
  await insertTransactions(db, [row(-25000, 'save', { counterpartyIban: 'NL00ABNA0000005678' })]);
  expect(await saveNudgeFor(db, cycle, NOW, 24)).toBeNull();
});
