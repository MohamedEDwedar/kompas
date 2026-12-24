import { eq } from 'drizzle-orm';
import { deleteReceipt } from '@/data/repos/receipts';
import { addPurchase, updatePurchase } from '@/data/repos/liabilities';
import { liabilityPayments, liabilityPurchases, transactions } from '@/data/schema';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { resetArea } from '@/services/reset';
import { freezeClock, klarna, mailWorld, NOW, orderMail, refundMail, type MailWorld, type TestMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// "Reset mail" keeps what is owed; the order read again after a new connection takes its own debt back.
const order = (o: Record<string, unknown> = {}) => orderMail({ ...klarna(), ...o });
const again = async (t: MailWorld, mails: TestMail[]) => { await t.connectMail(); await t.sync([], mails); };
const debts = async (t: MailWorld) => (await t.db.select().from(liabilityPurchases)).map((p) => [p.merchant, p.amountCents, p.firstDue]);

test.each(['mail', 'receipts'] as const)('reset %s and a new connection: owed once, one instalment, once in Shops', async (area) => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  await resetArea(t.db, area);
  if (area === 'receipts') await resetArea(t.db, 'mail');
  expect(await t.owed()).toBe(10000);
  await again(t, [order()]);
  expect(await t.owed()).toBe(10000);
  expect(await t.instalments()).toEqual([['2026-12-01', 10000]]);
  expect(await t.seen()).toEqual({ shops: [['Shop', 10000]], variable: 0, budget: 10000, out: 0 });
});

test('with € 30 refunded: € 70 before and after', async () => {
  const t = await mailWorld();
  const mails = [order(), refundMail({ cents: 3000 })];
  await t.sync([], mails);
  expect(await t.owed()).toBe(7000);
  await resetArea(t.db, 'mail');
  await again(t, mails);
  expect(await t.owed()).toBe(7000);
  expect(await t.instalments()).toEqual([['2026-12-01', 7000]]);
  expect((await t.seen()).shops).toEqual([['Shop', 7000]]);
});

test('refunded in full before the reset: nothing owed after it', async () => {
  const t = await mailWorld();
  const mails = [order(), refundMail()];
  await t.sync([], mails);
  await resetArea(t.db, 'mail');
  await again(t, mails);
  expect([await t.owed(), await debts(t)]).toEqual([0, []]);
});

test('payments made before the reset still count against the orders they paid', async () => {
  const t = await mailWorld();
  await t.sync([], [order({ id: 'old', day: '2026-10-01', order_id: 'OLD-1' }), order()]);
  const [paid] = await t.bankRows([{ day: '2026-10-31', cents: -10000, name: 'Klarna', named: true }]);
  const [p] = await t.db.select().from(liabilityPurchases);
  await t.db.insert(liabilityPayments).values({ liabilityId: p.liabilityId, transactionId: paid, amountCents: 10000, date: '2026-10-31' });
  await afterLiabilityChange(t.db, p.liabilityId, NOW);
  expect(await t.owed()).toBe(10000);
  await resetArea(t.db, 'mail');
  await again(t, [order()]); // the older order's mail is gone
  expect(await t.owed()).toBe(10000);
});

test('two orders of one shop on one day, one refunded in part: each has one debt again', async () => {
  const t = await mailWorld();
  const mails = [order(), order({ id: 'two', order_id: 'B-1002', total_cents: 8000, at: '2026-11-01T11:00:00Z' }), refundMail({ cents: 3000 })];
  await t.sync([], mails);
  expect(await t.owed()).toBe(15000);
  await resetArea(t.db, 'mail');
  await again(t, mails);
  expect(await t.owed()).toBe(15000);
  expect((await debts(t)).map((d) => d[1]).sort()).toEqual([7000, 8000]);
});

test('a debt of another shop, another day or added by hand is never taken', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  await resetArea(t.db, 'mail');
  await addPurchase(t.db, { provider: 'klarna', merchant: 'Elders', amountCents: 10000, plan: 'pay_later_30', categoryId: null, firstDue: '2026-12-01', date: '2026-11-01' });
  await again(t, [order({ id: 'e', order_id: 'E-1', merchant: 'Elders' }), order({ id: 'd', order_id: 'D-1', day: '2026-11-02' })]);
  expect((await debts(t)).sort()).toEqual([['Elders', 10000, '2026-12-01'], ['Elders', 10000, '2026-12-01'], ['Shop', 10000, '2026-12-01'], ['Shop', 10000, '2026-12-02']]);
});

test('an amount the owner set by hand stays when the order takes its debt back', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  const [p] = await t.db.select().from(liabilityPurchases);
  await updatePurchase(t.db, p.id, { merchant: 'Shop', amountCents: 8500 });
  await resetArea(t.db, 'mail');
  await again(t, [order()]);
  expect(await debts(t)).toEqual([['Shop', 8500, '2026-12-01']]);
  expect(await t.owed()).toBe(8500);
});

test('an order the owner deleted stays gone, and leaves the debt of the other one alone', async () => {
  const t = await mailWorld();
  const mails = [order(), order({ id: 'two', order_id: 'B-1002' })];
  await t.sync([], mails);
  await deleteReceipt(t.db, (await t.orders()).find((r) => r.number === 'B-1002')!.id);
  expect(await t.owed()).toBe(10000);
  await resetArea(t.db, 'mail');
  await again(t, mails);
  expect((await t.orders()).map((r) => r.number)).toEqual(['70012345']);
  expect(await t.owed()).toBe(10000);
  expect(await t.db.select().from(transactions).where(eq(transactions.source, 'manual'))).toHaveLength(1);
});
