import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { receipts, shareLinks, shareOutbox } from '@/data/schema';
import { deleteReceipt, insertMailReceipt, insertReceipt } from '@/data/repos/receipts';
import { receiptAdapter } from '../adapters/receipt';
import { recordLocalChange } from '../record';
import { createHouseholdRow, setSharedType } from '../repo';
import { switchOf, wireType } from '../records';
import { assertShareable } from '../shareable';
import { NOW, outbox } from '../testHelpers';

async function shared() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: NOW });
  await setSharedType(t.db, 'purchase', true);
  return t.db;
}
const order = { merchant: 'bol.com', orderId: 'A-1', purchasedAt: '2026-10-01', totalCents: 4999, paymentMethod: 'ideal', messageRef: 'gmail:abc', rawJson: '{"secret":1}', items: [{ name: 'Book', qty: 1, lineTotalCents: 4999 }] };
const records = async (db: Awaited<ReturnType<typeof shared>>) => (await outbox(db)).map((r) => JSON.parse(r.record) as { entity: { type: string }; field: string });

test('a receipt shares under the Purchases switch, on the wire as a purchase', () => {
  expect(switchOf('receipt')).toBe('purchase');
  expect(wireType('receipt')).toBe('purchase');
  expect(wireType('wish')).toBe('wish');
  expect(() => assertShareable('receipt', { orderId: 'x' })).toThrow();
});

test('an own mail receipt is recorded for sharing: the allowlist only, no order id, mail reference, raw text or method', async () => {
  const db = await shared();
  await insertMailReceipt(db, order, NOW);
  const rs = await records(db);
  expect(new Set(rs.map((r) => r.field))).toEqual(new Set(['_created', 'merchant', 'purchasedAt', 'totalCents', 'currency', 'categoryKey', 'items']));
  expect(new Set(rs.map((r) => r.entity.type))).toEqual(new Set(['purchase']));
  const sent = JSON.stringify(await outbox(db));
  for (const leak of ['A-1', 'gmail:abc', 'secret', 'ideal', 'orderId', 'messageRef']) expect(sent).not.toContain(leak);
  expect(sent).toContain('bol.com');
  expect((await db.select().from(shareLinks))[0].entityType).toBe('receipt');
});

test('a private receipt sends nothing; deleting a shared one records the delete', async () => {
  const db = await shared();
  const a = (await insertMailReceipt(db, order, NOW))!;
  await db.delete(shareOutbox);
  await deleteReceipt(db, a.id);
  expect((await records(db)).map((r) => r.field)).toEqual(['_deleted']);
  const p = (await insertMailReceipt(db, { ...order, orderId: 'A-2' }, NOW))!;
  await db.update(receipts).set({ private: 1 }).where(eq(receipts.id, p.id));
  await db.delete(shareOutbox);
  await deleteReceipt(db, p.id);
  expect(await outbox(db)).toHaveLength(0);
});

// Red when `receiptAdapter.read` loses its `source = 'mail'` filter (checked by removing it).
test('a store receipt is never shared: the adapter reads null for it', async () => {
  const db = await shared();
  const { id } = await insertReceipt(db, { source: 'lidl', merchant: 'Lidl', store: null, purchasedAt: '2026-10-01', totalCents: 500, imagePath: null, rawJson: null }, []);
  expect(await receiptAdapter.read(db, id)).toBeNull();
  await recordLocalChange(db, 'receipt', id, 'created', NOW);
  expect(await outbox(db)).toHaveLength(0);
});
