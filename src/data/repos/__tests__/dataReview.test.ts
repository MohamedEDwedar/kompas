import { makeTestDb } from '@/data/__tests__/testDb';
import { upsertAccount } from '../import';
import { receipts, transactions } from '@/data/schema';
import { removePlaceholder } from '../purchases';
import { merchantKey } from '@/normalise/merchant';
import { eq, sql } from 'drizzle-orm';
import { insertReceipt, countSameNameNorm } from '../receipts';
import { receiptItems, alerts } from '@/data/schema';
import { insertAlerts, raiseAlert } from '../alerts';
import { repairNameNorm } from '@/services/sync/steps/repairNameNorm';

const tx = (accountId: number, h: string) => ({ accountId, bookingDate: '2026-09-10', amountCents: -500, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'k', source: 'camt' as const, dedupeHash: h, needsReview: 0, createdAt: 't' });

// Deep review C6: the receipt link is two-way once an announced purchase merges into its bank row.
test('C6: removePlaceholder gives the bank row its receipt_id', async () => {
  const { db } = makeTestDb();
  const acc = { id: await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' }) };
  const [ph, bank] = await db.insert(transactions).values([tx(acc.id, 'p'), tx(acc.id, 'b')]).returning();
  const [rc] = await db.insert(receipts).values({ source: 'photo', merchant: 'AH', purchasedAt: '2026-09-10', totalCents: 500, status: 'parsed', transactionId: ph.id, createdAt: 't' }).returning();
  await removePlaceholder(db, ph.id, bank.id);
  const [b] = await db.select().from(transactions).where(eq(transactions.id, bank.id));
  expect(b.receiptId).toBe(rc.id);
});

// Deep review C13: a payee the normaliser strips to nothing still gets a key with a fallback.
test('C13: merchantKey never returns the bare "name:"', () => {
  expect(merchantKey({ counterpartyIban: null, counterpartyName: '1234', descriptionRaw: 'x', ownIbans: [] })).not.toBe('name:');
});

const item = (name: string) => ({ name, qty: 1, unitPriceCents: 100, lineTotalCents: 100, discountCents: 0 });
const rcpt = { source: 'photo', merchant: 'AH', store: null, purchasedAt: '2026-09-10', totalCents: 0, imagePath: null, rawJson: null, status: 'parsed' as const };

// Deep review P3: the same-name count is one indexed statement over name_norm; older rows are filled by the repair.
test('P3: count by name_norm, and the repair fills rows stored before the column', async () => {
  const { db } = makeTestDb();
  const { itemIds } = await insertReceipt(db, rcpt, [item('HV MELK 1L'), item('Halfvolle melk'), item('KAAS')]);
  expect(await countSameNameNorm(db, itemIds[0])).toBe(1);
  expect(await countSameNameNorm(db, itemIds[2])).toBe(0);
  await db.update(receiptItems).set({ nameNorm: '' });
  expect(await countSameNameNorm(db, itemIds[0])).toBe(0);
  await repairNameNorm(db);
  expect(await countSameNameNorm(db, itemIds[0])).toBe(1);
  expect((await db.select().from(receiptItems).where(eq(receiptItems.id, itemIds[2])))[0].nameNorm).toBe('kaas');
});

// Deep review C7: the dedupe key is unique; a second insert is a no-op, not a second alert.
test('C7: a repeated alert insert is ignored', async () => {
  const { db } = makeTestDb();
  const d = { kind: 'k', dedupeKey: 'k:1', severity: 'info' as const, payload: {}, scheduleAt: null, route: null };
  const now = new Date();
  expect(await insertAlerts(db, [d, d], now)).toHaveLength(1);
  expect(await raiseAlert(db, d, now)).toBe(false);
  expect(await db.select().from(alerts)).toHaveLength(1);
});

import { listUnlinkedAround } from '../receipts';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import { pruneDiagnostics } from '@/services/history';
import { syncRuns, llmCalls } from '@/data/schema';

// Deep review P7: the day window is in SQL, and the rematch skips old never-linked (cash) receipts unless it is a full pass.
test('P7: listUnlinkedAround is windowed; rematch skips receipts past the horizon unless full', async () => {
  const { db } = makeTestDb();
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertReceipt(db, { ...rcpt, purchasedAt: '2024-01-05', totalCents: 500 }, []);
  await insertReceipt(db, { ...rcpt, purchasedAt: '2026-09-10T12:00:00', totalCents: 700 }, []);
  expect((await listUnlinkedAround(db, '2026-09-11', 2)).map((r) => r.totalCents)).toEqual([700]);
  await db.insert(transactions).values({ ...tx(acc, 'old'), bookingDate: '2024-01-05', amountCents: -500, merchantKey: 'name:AH' });
  const now = new Date('2026-09-12T12:00:00Z');
  expect((await rematchReceipts(db, now)).linked).toBe(0);
  expect((await rematchReceipts(db, now, { full: true })).linked).toBe(1);
});

// Deep review P8: diagnostics older than 90 days go.
test('P8: pruneDiagnostics deletes old sync_runs and llm_calls', async () => {
  const { db } = makeTestDb();
  await db.insert(syncRuns).values([{ job: 'sync', startedAt: '2026-01-01T00:00:00Z', status: 'ok', inserted: 0, skipped: 0 }, { job: 'sync', startedAt: '2026-09-10T00:00:00Z', status: 'ok', inserted: 0, skipped: 0 }]);
  await db.insert(llmCalls).values({ task: 't', provider: 'p', model: 'm', promptVersion: '1', ms: 1, ok: 1, createdAt: '2026-01-01T00:00:00Z' });
  await pruneDiagnostics(db, new Date('2026-09-12T00:00:00Z'));
  expect(await db.select().from(syncRuns)).toHaveLength(1);
  expect(await db.select().from(llmCalls)).toHaveLength(0);
});
