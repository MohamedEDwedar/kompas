import { eq } from 'drizzle-orm';
import { raiseAlert } from '@/data/repos/alerts';
import { categoryIdByKey } from '@/data/repos/categories';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { linkReceipt } from '@/data/repos/receipts';
import { deleteSetting } from '@/data/repos/settings';
import { listUnfinished } from '@/data/repos/transactions';
import { commitments, liabilityPurchases, mailMessages, transactions } from '@/data/schema';
import { resetArea } from '@/services/reset';
import { freezeClock, klarna, mailWorld, NOW, orderMail, type MailWorld, type TestMail } from '@/test-utils/mailFixture';
import { PAY_LATER_MARKER, repairPayLater } from '../repairPayLater';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

const order = (o: Record<string, unknown> = {}) => orderMail({ ...klarna(), ...o });
const debts = (t: MailWorld) => t.db.select().from(liabilityPurchases);
/** One order as its mails tell it, and before its debt others without an order: made at `made`, the same in all else. */
async function beside(made: string[], ...mails: TestMail[]): Promise<MailWorld> {
  const t = await mailWorld();
  await t.sync([], mails);
  const [{ id, ...p }] = await debts(t);
  await t.db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, id));
  for (const createdAt of made) await t.db.insert(liabilityPurchases).values({ ...p, receiptId: null, transactionId: null, createdAt });
  await t.db.insert(liabilityPurchases).values(p);
  await afterLiabilityChange(t.db, p.liabilityId, NOW);
  expect(await t.owed()).toBe(10000 * (made.length + 1));
  return t;
}
const afterRepair = async (t: MailWorld) => { await repairPayLater(t.db, NOW); return t.owed(); };

describe('a debt without its order beside the same one with its order', () => {
  test('made before the order\'s mail came in: another order\'s, both stay', async () => {
    expect(await afterRepair(await beside(['2026-11-01T10:05:00.000Z'], order({ at: '2026-11-01T15:00:00Z' })))).toBe(20000);
  });

  test('one printed due date, orders of different days: both stay', async () => {
    const t = await beside(['2026-10-02T08:00:00.000Z'], orderMail({ payment_method: 'klarna', bnpl: { plan: 'pay_later_30', instalments: [{ due: '2026-12-01', amount_cents: 10000 }] }, day: '2026-10-20' }));
    expect(await afterRepair(t)).toBe(20000);
  });

  test('a double goes, also when the newest mail of the order came after its first debt', async () => {
    const t = await beside(['2026-11-02T08:00:00.000Z'], order(), order({ id: 'later', at: '2026-11-15T09:00:00Z', purchased_at: null })); // read first, so the receipt is dated by it
    expect((await t.db.select().from(mailMessages)).map((m) => m.purchaseId)).toEqual([1, 1]);
    expect(await afterRepair(t)).toBe(10000);
  });

  test('the two times are compared as times: Outlook writes them without milliseconds', async () => {
    const t = await beside(['2026-11-02T08:00:00.000Z'], order());
    await t.db.update(mailMessages).set({ receivedAt: '2026-11-02T08:00:00Z' });
    expect(await afterRepair(t)).toBe(10000);
  });

  test('its mails are gone from the phone: the order\'s day decides', async () => {
    for (const [day, owed] of [['2026-11-05', 20000], ['2026-11-02', 10000]] as const) {
      const t = await beside(['2026-11-02T08:00:00.000Z'], order({ day }));
      await t.db.delete(mailMessages);
      expect([day, await afterRepair(t)]).toEqual([day, owed]);
    }
  });

  test('stopped before its marker and run again: the second real debt stays', async () => {
    const t = await beside(['2026-11-02T08:00:00.000Z', '2026-11-02T08:00:00.000Z'], order());
    expect(await afterRepair(t)).toBe(20000);
    await deleteSetting(t.db, PAY_LATER_MARKER);
    expect(await afterRepair(t)).toBe(20000);
  });
});

test('M1: a refund mark of before 5 Oct, keyed by a purchase that had this receipt\'s number, refunds nothing', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  await t.db.delete(liabilityPurchases); // the owner took it off Outstanding, before that was marked as an edit
  const [{ id }] = await t.orders();
  await raiseAlert(t.db, { kind: 'refund_received', dedupeKey: `refund_received:${id}:10000:2026-08-09`, severity: 'info', payload: { merchant: 'Elders', cents: 10000, purchasedAt: '2026-08-01' }, scheduleAt: null, route: null }, NOW);
  await repairPayLater(t.db, NOW);
  expect((await t.orders())[0].refunded).toBeNull();
  expect(await t.rows()).toHaveLength(1);
});

test('M2: a financing table with interest adds up to more than the price, and stays', async () => {
  const t = await mailWorld();
  await t.sync([], [orderMail({ payment_method: 'klarna', total_cents: 60000, bnpl: { plan: 'financing', instalments: ['2026-12-01', '2027-01-01', '2027-02-01'].map((due) => ({ due, amount_cents: 20800 })) } })]);
  await resetArea(t.db, 'mail');
  await repairPayLater(t.db, NOW);
  expect(await t.instalments()).toEqual([['2026-12-01', 20800], ['2027-01-01', 20800], ['2027-02-01', 20800]]);
});

/** A new row an order took before it had a name, as an earlier version left it. */
async function nameless(set: Partial<typeof transactions.$inferInsert>, name = 'Shop') {
  const t = await mailWorld();
  await t.sync([], [orderMail({ merchant: name })]);
  const [tx] = await t.bankRows([{ day: '2026-11-02', cents: -10000, name }]);
  await linkReceipt(t.db, (await t.orders())[0].id, tx, 0.6);
  await t.db.update(transactions).set(set).where(eq(transactions.id, tx));
  const row = async () => (await t.rows()).find((r) => r.id === tx)!;
  return { t, tx, row };
}

test('M3: a row without a name that waited for the owner is offered again while the classifier cannot be reached', async () => {
  const { t, tx, row } = await nameless({ needsReview: 1 }, 'Nieuw');
  await repairPayLater(t.db, NOW);
  await t.sync([], []); // offline: named, not filed
  expect(await row()).toMatchObject({ merchantKey: 'name:NIEUW', categoryId: null });
  expect(await listUnfinished(t.db)).toEqual([tx]);
});

test('M4: stopped between the spend row and its debt, the order counts as paid later again at the next sync', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  await t.db.update(liabilityPurchases).set({ transactionId: null });
  expect((await t.seen()).variable).toBe(10000);
  await t.sync([], []);
  expect(await t.seen()).toEqual({ shops: [['Shop', 10000]], variable: 0, budget: 10000, out: 0 });
  expect(await t.rows()).toHaveLength(1);
});

test('M5: a row linked to a fixed cost by hand keeps that cost\'s category', async () => {
  const { t, tx, row } = await nameless({ needsReview: 0 });
  const categoryId = (await categoryIdByKey(t.db, 'wonen'))!;
  const [c] = await t.db.insert(commitments).values({ label: 'Rent', amountCents: 10000, cadence: 'monthly', dueDay: 2, categoryId, confirmed: 1, merchantKey: 'name:RENT' }).returning({ id: commitments.id });
  await t.db.update(transactions).set({ commitmentId: c.id, categoryId, categorySource: 'commitment' }).where(eq(transactions.id, tx));
  await repairPayLater(t.db, NOW);
  await t.sync([], []);
  expect(await row()).toMatchObject({ commitmentId: c.id, categoryId, categorySource: 'commitment' });
});
