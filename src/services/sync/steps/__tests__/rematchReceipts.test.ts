import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { upsertAccount, insertTransactions, type NewTransaction } from '@/data/repos/import';
import { listDebitsAround } from '@/data/repos/transactions';
import { receipts, transactions } from '@/data/schema';
import { rematchReceipts } from '../rematchReceipts';

const now = new Date('2026-09-13T12:00:00+02:00');

async function setup() {
  const { db } = makeTestDb();
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const tx = (i: number, bookingDate: string, amountCents: number, merchantKey: string, displayName: string): NewTransaction => ({
    accountId, bookingDate, valueDate: bookingDate, amountCents, currency: 'EUR', counterpartyName: displayName, counterpartyIban: null,
    descriptionRaw: displayName, merchantKey, displayName, source: 'camt', externalRef: null, dedupeHash: `h${i}`, needsReview: 0, createdAt: '2026-09-13T00:00:00.000Z',
  });
  await insertTransactions(db, [
    tx(1, '2026-09-12', -3418, 'name:LIDL', 'Lidl'),
    tx(2, '2026-09-01', -3418, 'name:LIDL', 'Lidl'),
    tx(3, '2026-09-12', 3418, 'name:LIDL', 'Lidl'),
    tx(4, '2026-09-11', -6742, 'name:ALBERT HEIJN', 'Albert Heijn'),
  ]);
  const receipt = (merchant: string, purchasedAt: string, totalCents: number) => ({ source: 'photo' as const, merchant, purchasedAt, totalCents, status: 'parsed' as const, createdAt: '2026-09-13T00:00:00.000Z' });
  await db.insert(receipts).values([receipt('Lidl', '2026-09-12', 3418), receipt('Jumbo', '2026-09-12', 999)]);
  return db;
}

test('listDebitsAround gives debits within ±days of the date, not credits', async () => {
  const db = await setup();
  const rows = await listDebitsAround(db, '2026-09-12', 3);
  expect(rows.map((r) => [r.bookingDate, r.amountCents, r.receiptId])).toEqual([['2026-09-12', -3418, null], ['2026-09-11', -6742, null]]);
});

test('an unlinked receipt is linked both ways with its confidence; a second run links nothing', async () => {
  const db = await setup();
  expect(await rematchReceipts(db, now)).toEqual({ linked: 1 });
  const [lidl] = await db.select().from(receipts).where(eq(receipts.merchant, 'Lidl'));
  const [tx] = await db.select().from(transactions).where(eq(transactions.id, lidl.transactionId!));
  expect([tx.bookingDate, tx.amountCents, tx.receiptId, lidl.matchConfidence]).toEqual(['2026-09-12', -3418, lidl.id, 1]);
  const [jumbo] = await db.select().from(receipts).where(eq(receipts.merchant, 'Jumbo'));
  expect(jumbo.transactionId).toBeNull();
  expect(await rematchReceipts(db, now)).toEqual({ linked: 0 });
});

test('a receipt dated with a time (an imported store receipt) is matched on its day', async () => {
  const db = await setup();
  await db.update(receipts).set({ purchasedAt: '2026-09-12T17:41:00.000Z' }).where(eq(receipts.merchant, 'Lidl'));
  expect(await rematchReceipts(db, now)).toEqual({ linked: 1 });
});
