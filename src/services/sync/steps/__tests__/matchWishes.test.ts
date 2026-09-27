import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { addWish, listWishes } from '@/data/repos/wishlist';
import { transactions } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { matchWishes } from '../matchWishes';

// Phase 6b Task 5 (§15.5): a new debit that pays a parked wish marks it bought and links it.
test('the Zalando debit for the parked sneakers marks the wish bought; other debits leave wishes alone', async () => {
  const { db } = makeTestDb();
  const now = new Date('2026-09-14T10:00:00+02:00');
  const sneakers = await addWish(db, { label: 'Sneakers', amountCents: 8000 }, new Date('2026-09-06T10:00:00+02:00'));
  const lamp = await addWish(db, { label: 'Lamp', amountCents: 4000 }, new Date('2026-09-06T10:00:00+02:00'));
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const row = (desc: string, cents: number, hash: string) => ({ accountId: acc, bookingDate: '2026-09-13', amountCents: cents, currency: 'EUR', descriptionRaw: desc, merchantKey: '', source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't' });
  const { inserted } = await insertTransactions(db, [row('Zalando', -7995, 'a'), row('Hema', -4000, 'b')]);
  await db.update(transactions).set({ displayName: 'Zalando Sneakers' }).where(eq(transactions.id, inserted[0]));
  await db.update(transactions).set({ displayName: 'HEMA' }).where(eq(transactions.id, inserted[1]));
  expect(await matchWishes(db, inserted, now)).toBe(1);
  const wishes = await listWishes(db);
  expect(wishes.find((w) => w.id === sneakers)).toMatchObject({ status: 'bought', transactionId: inserted[0] });
  expect(wishes.find((w) => w.id === lamp)).toMatchObject({ status: 'parked', transactionId: null });
});
