import { eq } from 'drizzle-orm';
import { makeTestDb } from '../../__tests__/testDb';
import { accounts, transactions } from '../../schema';
import { getTransaction, listTransactions } from '../transactions';
import { mapTxRow } from '@/hooks/useTransactions';

// Closeout #10: the refunded flag is stored (transactions.refunded_at, migration 0003) and read back
// into the row model — on a real, non-demo database with only the app's own migrations.
test('refunded_at drives TxRowModel.refunded; rows without it stay unrefunded', async () => {
  const { db } = makeTestDb();
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening •••• 6789', createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  const row = (id: number, name: string) => ({
    id, accountId: a.id, bookingDate: '2026-09-02', amountCents: -3995, descriptionRaw: name, merchantKey: name.toLowerCase(), displayName: name,
    source: 'camt' as const, dedupeHash: `t-${id}`, createdAt: '2026-09-02T10:00:00.000Z',
  });
  await db.insert(transactions).values([{ ...row(1, 'Zalando'), refundedAt: '2026-09-12' }, row(2, 'Jumbo')]);

  const now = new Date('2026-09-13T12:00:00Z');
  const byName = Object.fromEntries((await listTransactions(db, {})).map((r) => [r.displayName, mapTxRow(r, now, 'en').refunded]));
  expect(byName).toEqual({ Zalando: true, Jumbo: false });
  expect((await getTransaction(db, 1))?.refunded).toBe(true);

  // Clearing the column (a refund reversed) clears the flag.
  await db.update(transactions).set({ refundedAt: null }).where(eq(transactions.id, 1));
  expect((await getTransaction(db, 1))?.refunded).toBe(false);
});
