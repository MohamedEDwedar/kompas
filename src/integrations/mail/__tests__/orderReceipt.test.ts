import { makeTestDb } from '@/data/__tests__/testDb';
import { receipts, purchases } from '@/data/schema';
import type { Extraction } from '../extract';
import { recordedMethod, storeOrderReceipt } from '../sync';

const now = new Date('2026-09-13T12:00:00+02:00');
const e = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 6150, currency: 'EUR', payment_method: 'ideal', items: [{ name: 'Desk lamp', qty: 1, line_total_cents: 4650 }], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 1, ...o });
const ref = { messageRef: 'gmail:1:abc', receivedAt: '2026-09-11T08:00:00Z' };

test('an order mail makes a receipt, no purchase and no placeholder', async () => {
  const { db } = makeTestDb();
  const r = await storeOrderReceipt(db, e(), ref, now);
  expect(r).toMatchObject({ created: true });
  expect((await db.select().from(receipts))[0]).toMatchObject({ source: 'mail', merchant: 'bol.com', purchasedAt: '2026-09-11', totalCents: 6150, transactionId: null });
  expect(await db.select().from(purchases)).toHaveLength(0);
});

test('a mail without an order date takes the day it arrived', async () => {
  const { db } = makeTestDb();
  await storeOrderReceipt(db, e({ purchased_at: null }), ref, now);
  expect((await db.select().from(receipts))[0].purchasedAt).toBe('2026-09-11');
});

// Decision 7.2: an uncertain pay-later order is recorded anyway, as pay later.
test('the method a mail is recorded with', () => {
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'ideal', review: true, ask: { debt: 'klarna', direct: 'ideal' } })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'klarna' }, { method: 'klarna', review: true, ask: { debt: 'klarna', direct: 'ideal' } })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'unknown', review: true })).toBe('unknown');
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'klarna', review: false })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'card' }, undefined)).toBe('card');
});
