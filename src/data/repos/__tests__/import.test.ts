import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { upsertAccount, insertTransactions, recordSyncRun } from '../import';
import { firstImportedAt, listUncategorised, setCategory } from '../transactions';
import { accounts, syncRuns, transactions } from '@/data/schema';
import { parseCamt } from '@/integrations/import/providers/camt053';
import { dedupeHash } from '@/integrations/import';
import { seedTaxonomy } from '@/data/seed';

const T = '2026-09-13T00:00:00.000Z';
async function importedMonth() {
  const { db } = makeTestDb();
  const [st] = parseCamt(fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/camt/full-month.xml'), 'utf8'));
  const accountId = await upsertAccount(db, { iban: st.iban, provider: 'camt', currency: 'EUR' });
  const rows = st.entries.map((e, i) => ({ accountId, bookingDate: e.bookingDate, valueDate: e.valueDate, amountCents: e.amountCents, currency: e.currency, counterpartyName: e.counterpartyName, counterpartyIban: e.counterpartyIban, descriptionRaw: e.descriptionRaw, merchantKey: i === 0 ? 'transfer:own' : `name:M${i}`, source: 'camt' as const, externalRef: e.externalRef, dedupeHash: dedupeHash(e), needsReview: e.needsReview ? 1 : 0, createdAt: T }));
  return { db, rows };
}

test('re-import inserts 0', async () => {
  const { db, rows } = await importedMonth();
  const first = await insertTransactions(db, rows);
  const second = await insertTransactions(db, rows);
  expect(first.inserted.length).toBe(rows.length);
  expect(second.inserted).toEqual([]);
  expect(second.ignored).toBe(rows.length);
});

test('upsertAccount is idempotent on IBAN and names a new account by its last four digits', async () => {
  const { db } = makeTestDb();
  const a = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  expect(await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR', balanceCents: 5, balanceAsOf: '2026-09-12' })).toBe(a);
  const [row] = await db.select().from(accounts).where(eq(accounts.id, a));
  expect(row).toEqual(expect.objectContaining({ name: 'Rekening •••• 1234', balanceCents: 5, balanceAsOf: '2026-09-12' }));
});

test('recordSyncRun writes the job, status and counts Diagnostics reads', async () => {
  const { db } = makeTestDb();
  await recordSyncRun(db, { source: 'camt', startedAt: T, finishedAt: T, ok: false, newCount: 3, dupCount: 2, error: 'unknown-format' });
  expect(await db.select().from(syncRuns)).toEqual([expect.objectContaining({ job: 'camt', status: 'error', inserted: 3, skipped: 2, error: 'unknown-format' })]);
});

test('listUncategorised skips own transfers and categorised rows; setCategory records source and prompt version', async () => {
  const { db, rows } = await importedMonth();
  await seedTaxonomy(db);
  const { inserted } = await insertTransactions(db, rows);
  const open = await listUncategorised(db, inserted);
  expect(open.map((r) => r.merchantKey)).not.toContain('transfer:own');
  expect(open).toHaveLength(inserted.length - 1);
  await setCategory(db, open[0].id, 1, 'llm', 'categorise.v1');
  expect((await listUncategorised(db)).map((r) => r.id)).not.toContain(open[0].id);
  const [tx] = await db.select().from(transactions).where(eq(transactions.id, open[0].id));
  expect(tx).toEqual(expect.objectContaining({ categoryId: 1, categorySource: 'llm', promptVersion: 'categorise.v1' }));
});

// Phase 1 Task 10: the backup banner counts its 7 days from the first import.
test('firstImportedAt is the earliest created_at, or null with no transactions', async () => {
  const { db, rows } = await importedMonth();
  expect(await firstImportedAt(db)).toBeNull();
  await insertTransactions(db, [{ ...rows[1], createdAt: '2026-09-20T10:00:00.000Z' }, { ...rows[2], createdAt: '2026-09-14T10:00:00.000Z' }]);
  expect(await firstImportedAt(db)).toBe('2026-09-14T10:00:00.000Z');
});
