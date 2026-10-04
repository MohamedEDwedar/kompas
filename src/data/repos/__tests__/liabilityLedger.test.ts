import { makeTestDb } from '@/data/__tests__/testDb';
import { liabilityPurchases, receipts } from '@/data/schema';
import { addLiabilityPurchase, liabilityForProvider } from '../liabilities';
import { afterLiabilityChange } from '../liabilityLedger';

const now = new Date('2026-09-13T12:00:00+02:00');

test('the seams both lanes rely on: a purchase can point at its receipt, and the change hook exists', async () => {
  const { db } = makeTestDb();
  const liabilityId = await liabilityForProvider(db, 'klarna', 'Klarna', now);
  expect(liabilityId).not.toBeNull();
  const receiptId = (await db.insert(receipts).values({ source: 'mail', merchant: 'bol.com', purchasedAt: '2026-09-11', totalCents: 10300, status: 'confirmed', createdAt: 'now' }).returning({ id: receipts.id }))[0].id;
  const id = await addLiabilityPurchase(db, { liabilityId: liabilityId!, merchant: 'bol.com', amountCents: 10300, plan: 'pay_later_30', schedule: [], source: 'mail', categoryId: null, transactionId: null, purchasedAt: '2026-09-11', receiptId }, now);
  expect((await db.select().from(liabilityPurchases))[0]).toMatchObject({ id, receiptId });
  await expect(afterLiabilityChange(db, liabilityId!, now)).resolves.toBeUndefined();
});
