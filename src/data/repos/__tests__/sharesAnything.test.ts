import { makeTestDb } from '@/data/__tests__/testDb';
import { shareSplits } from '@/data/schema';
import { sharesAnything } from '../myShare';

test('true as soon as something is shared in a household: what the notes on Groceries and What changed go by', async () => {
  const { db } = makeTestDb();
  expect(await sharesAnything(db)).toBe(false);
  await db.insert(shareSplits).values({ kind: 'purchase', attachedId: 1, label: 'Shop', amountCents: 1000, payerId: 'a', mode: 'equal', sharesJson: '{"a":500,"b":500}', purchaseShareId: 'c', updatedAt: '2026-10-04T10:00:00.000Z' });
  expect(await sharesAnything(db)).toBe(true);
});
