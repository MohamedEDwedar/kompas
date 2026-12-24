import { eq } from 'drizzle-orm';
import { liabilityPurchases, receipts, transactions } from '@/data/schema';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { deleteReceipt } from '@/data/repos/receipts';
import { log } from '@/lib/log';
import { resetArea } from '@/services/reset';
import { instalmentSchedule } from '@/integrations/liabilities/bnplCommon';
import { freezeClock, klarna, mailWorld, NOW, orderMail, refundMail, type MailWorld } from '@/test-utils/mailFixture';
import { repairPayLater } from '../repairPayLater';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();
beforeEach(() => log.clear());

const NOTHING = { transactions: 0, plan: false };
const order = (o: Record<string, unknown> = {}) => orderMail({ ...klarna(), ...o });
const debts = (t: MailWorld) => t.db.select().from(liabilityPurchases);
const logged = () => log.entries().filter((e) => e.msg.startsWith('repair.payLater'));
/** What an earlier version left after a reset and a new connection: the debt once more, without its order. */
async function doubled(t: MailWorld, n = 0): Promise<void> {
  const all = await debts(t);
  const { id: _id, ...p } = all[n];
  await t.db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, all[n].id));
  const [old] = await t.db.insert(liabilityPurchases).values({ ...p, receiptId: null, transactionId: null, createdAt: '2026-11-02T00:00:00.000Z' }).returning();
  await t.db.insert(liabilityPurchases).values({ ...p });
  await afterLiabilityChange(t.db, old.liabilityId, NOW);
}

test('a doubled debt goes once, is in the log by id only, and a second run changes nothing', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  await doubled(t);
  expect(await t.owed()).toBe(20000);
  expect((await repairPayLater(t.db, NOW)).plan).toBe(true);
  expect(await t.owed()).toBe(10000);
  const [kept] = await debts(t);
  expect(kept).toMatchObject({ receiptId: (await t.orders())[0].id, createdAt: '2026-11-02T00:00:00.000Z' });
  expect((await t.seen()).shops).toEqual([['Shop', 10000]]);
  expect(logged().map((e) => e.data)).toEqual([{ debt: expect.any(Number), kept: kept.id, liability: kept.liabilityId, receipt: kept.receiptId }]);
  expect(JSON.stringify(logged())).not.toMatch(/Shop|10000|70012345/);
  expect(await repairPayLater(t.db, NOW)).toEqual(NOTHING);
});

test('two real orders of one shop, day and amount: neither debt goes, also when the owner deleted the receipt of one', async () => {
  const t = await mailWorld();
  await t.sync([], [order(), order({ id: 'two', order_id: 'B-1002' })]);
  expect(await repairPayLater(t.db, NOW)).toEqual(NOTHING);
  expect(await t.owed()).toBe(20000);
  // Now: the debt goes with its receipt, there is nothing to take for a double.
  const u = await mailWorld();
  await u.sync([], [order(), order({ id: 'two', order_id: 'B-1002' })]);
  await deleteReceipt(u.db, (await u.orders())[1].id);
  await repairPayLater(u.db, NOW);
  expect([await u.owed(), (await debts(u)).length]).toEqual([10000, 1]);
  // A debt that did stay behind, beside the other order's: the deleted order's tombstone keeps both.
  const v = await mailWorld();
  await v.sync([], [order(), order({ id: 'two', order_id: 'B-1002' })]);
  await deleteReceipt(v.db, (await v.orders())[1].id);
  await doubled(v);
  await repairPayLater(v.db, NOW);
  expect([await v.owed(), (await debts(v)).length, logged().length]).toEqual([20000, 2, 0]);
});

test('two such orders both doubled: two debts are left; one order read again and one not: also two', async () => {
  const t = await mailWorld();
  await t.sync([], [order(), order({ id: 'two', order_id: 'B-1002' })]);
  await doubled(t, 0);
  await doubled(t, 0);
  expect(await t.owed()).toBe(40000);
  await repairPayLater(t.db, NOW);
  expect(await t.owed()).toBe(20000);
  const u = await mailWorld();
  await u.sync([], [order(), order({ id: 'two', order_id: 'B-1002' })]);
  await resetArea(u.db, 'mail');
  const [a] = await debts(u);
  const { id: _id, ...p } = a;
  await u.connectMail();
  await u.sync([], [order({ day: '2026-10-05', order_id: 'C-1' })]);
  await u.db.insert(liabilityPurchases).values({ ...p, receiptId: (await u.orders())[0].id });
  await repairPayLater(u.db, NOW);
  expect((await debts(u)).filter((d) => d.firstDue === '2026-12-01')).toHaveLength(2);
});

test('left alone: another amount, another day, another shop', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  const [{ id: _id, ...p }] = await debts(t);
  await t.db.delete(liabilityPurchases);
  await t.db.insert(liabilityPurchases).values([{ ...p, receiptId: null, amountCents: 9000 }, { ...p, receiptId: null, firstDue: '2026-12-02' }, { ...p, receiptId: null, merchant: 'Elders' }, p]);
  await repairPayLater(t.db, NOW);
  expect(await debts(t)).toHaveLength(4);
});

test('an order refunded in part before the update: spend row, total and table follow its refund', async () => {
  const t = await mailWorld();
  await t.sync([], [order(klarna('pay_in_3')), refundMail({ cents: 3000 })]);
  await t.db.update(transactions).set({ amountCents: -10000 });
  await t.db.update(receipts).set({ totalCents: 10000 });
  await t.db.update(liabilityPurchases).set({ scheduleJson: JSON.stringify(instalmentSchedule(10000, 'pay_in_3', '2026-11-01')) });
  await repairPayLater(t.db, NOW);
  expect(await t.instalments()).toEqual([['2026-11-01', 3334], ['2026-12-01', 3333], ['2026-12-31', 333]]);
  expect(await t.seen()).toEqual({ shops: [['Shop', 7000]], variable: 0, budget: 7000, out: 0 });
  expect((await t.orders())[0].total).toBe(7000);
  expect(logged()).toHaveLength(1);
});

test('refunded in full through parts before the update: it counts nothing any more', async () => {
  const t = await mailWorld();
  await t.sync([], [order(), refundMail({ cents: 3000 })]);
  // As an earlier version left it: the second refund took the debt, not the order.
  const { raiseAlert } = require('@/data/repos/alerts') as typeof import('@/data/repos/alerts');
  const id = (await t.orders())[0].id;
  await raiseAlert(t.db, { kind: 'refund_received', dedupeKey: `refund_received:${id}:7000:2026-11-15`, severity: 'info', payload: {}, scheduleAt: null, route: null }, NOW);
  await t.db.delete(liabilityPurchases);
  await t.db.update(transactions).set({ amountCents: -10000 });
  await t.db.update(receipts).set({ totalCents: 10000 });
  expect((await t.seen()).variable).toBe(10000);
  await repairPayLater(t.db, NOW);
  expect(await t.seen()).toEqual({ shops: [], variable: 0, budget: 0, out: 0 });
  expect((await t.orders())[0].refunded).toBe('2026-11-15');
});

test('an order the owner took off Outstanding, or whose amount they typed, is not touched', async () => {
  const { deletePurchase, updatePurchase } = require('@/data/repos/liabilities') as typeof import('@/data/repos/liabilities');
  const t = await mailWorld();
  await t.sync([], [order(), order({ id: 'two', order_id: 'B-1002', day: '2026-11-03' }), refundMail({ cents: 3000, number: 'B-1002' })]);
  const number = Object.fromEntries((await t.orders()).map((r) => [r.id, r.number]));
  const [a, b] = (await debts(t)).sort((x, y) => number[x.receiptId!]!.localeCompare(number[y.receiptId!]!)); // 70012345, B-1002
  await deletePurchase(t.db, a.id);
  await updatePurchase(t.db, b.id, { merchant: 'Shop', amountCents: 8000 });
  const before = [await t.rows(), await debts(t), await t.orders()];
  await repairPayLater(t.db, NOW);
  expect([await t.rows(), await debts(t), await t.orders()]).toEqual(before);
});

test('a row without a name that was filed under Other is named and filed again; an order out of the old reach is linked', async () => {
  const t = await mailWorld();
  await t.sync([], [orderMail()]);
  const [tx, old] = await t.bankRows([{ day: '2026-11-02', cents: -10000 }, { day: '2026-07-02', cents: -4000, named: true }]);
  const { linkReceipt, insertReceipt } = require('@/data/repos/receipts') as typeof import('@/data/repos/receipts');
  await linkReceipt(t.db, (await t.orders())[0].id, tx, 0.6);
  const { categoryIdByKey } = require('@/data/repos/categories') as typeof import('@/data/repos/categories');
  await t.db.update(transactions).set({ categoryId: await categoryIdByKey(t.db, 'overig'), needsReview: 1 }).where(eq(transactions.id, tx));
  const { id } = await insertReceipt(t.db, { source: 'mail', merchant: 'Shop', store: null, purchasedAt: '2026-07-01', totalCents: 4000, imagePath: null, rawJson: null }, []);
  await repairPayLater(t.db, NOW);
  await t.sync([], []);
  expect((await t.rows()).find((r) => r.id === tx)).toMatchObject({ merchantKey: 'name:SHOP', displayName: 'Shop' });
  expect((await t.seen()).budget).toBe(10000);
  expect((await t.orders()).find((r) => r.id === id)!.tx).toBe(old);
});
