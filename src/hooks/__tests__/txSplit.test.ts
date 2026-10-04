import { makeTestDb } from '@/data/__tests__/testDb';
import { purchases } from '@/data/schema';
import { createHouseholdRow, addMember } from '@/sharing/repo';
import { setSplit } from '@/data/repos/split';
import { loadTxSplit } from '../useSharingSplit';

jest.mock('@/integrations/secrets/secureStore', () => ({ getSecret: async () => null, setSecret: async () => undefined, deleteSecret: async () => undefined }));
const NOW = new Date('2026-10-04T10:00:00.000Z');
const ME = 'a'.repeat(32), SARA = 'b'.repeat(32);

async function setup(withHousehold = true) {
  const { db } = makeTestDb();
  if (withHousehold) {
    await createHouseholdRow(db, { name: 'Thuis', myMemberId: ME, now: NOW });
    await addMember(db, { id: ME, name: 'Mohamed', color: 'brand', publicKey: 'x', joinedAt: '2026-10-01T00:00:00.000Z' });
    await addMember(db, { id: SARA, name: 'Sara', color: 'vers', publicKey: 'x', joinedAt: '2026-10-02T00:00:00.000Z' });
  }
  const p = (await db.insert(purchases).values({ source: 'manual', merchant: 'Albert Heijn', merchantKey: 'name:ah', purchasedAt: '2026-09-12', totalCents: 6742, status: 'matched', transactionId: 55, createdAt: 't' }).returning({ id: purchases.id }))[0].id;
  return { db, p };
}

test('no household, no purchase behind the row, or a private purchase: nothing to split', async () => {
  const { db } = await setup(false);
  expect(await loadTxSplit(db, 55)).toBeNull();
  const t = await setup();
  expect(await loadTxSplit(t.db, 999)).toBeNull();
  await t.db.update(purchases).set({ private: 1 });
  expect(await loadTxSplit(t.db, 55)).toBeNull();
});

test('a purchase behind the row offers the split; once split it gives the ratio, my share and what the other owes', async () => {
  const { db, p } = await setup();
  const before = (await loadTxSplit(db, 55))!;
  expect(before.split).toBeNull();
  expect(before.purchase).toMatchObject({ attachedId: p, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12' });
  await setSplit(db, { kind: 'purchase', attachedId: p, label: 'Albert Heijn', amountCents: 6742, payerId: ME, mode: 'equal', shares: { [ME]: 3371, [SARA]: 3371 }, purchaseShareId: before.purchase.purchaseShareId, since: '2026-09-12' }, NOW);
  const after = (await loadTxSplit(db, 55))!;
  expect(after.split).toEqual({ ratio: '50 / 50', yourShareCents: 3371, owes: [{ name: 'Sara', cents: 3371 }] });
  expect(after.purchase.purchaseShareId).toBe(before.purchase.purchaseShareId);
});
