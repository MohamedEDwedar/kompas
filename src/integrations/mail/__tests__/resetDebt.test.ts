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

// L3 of the refund review: the order read first took the first lower debt, also one that another order's refund had left.
test('two orders each lowered by a refund: read again, each takes the highest debt that is not above its own amount', async () => {
  const t = await mailWorld();
  const z = order({ id: 'z', order_id: 'Z-1001', total_cents: 7000 }), y = order({ id: 'y', order_id: 'Y-1002', total_cents: 8000, at: '2026-11-01T11:00:00Z' });
  const mails = [z, y, refundMail({ id: 'rz', number: 'Z-1001', cents: 3000 }), refundMail({ id: 'ry', number: 'Y-1002', cents: 500 })];
  await t.sync([], [z]); // its debt is the older one
  await t.sync([], mails);
  expect((await debts(t)).map((d) => d[1])).toEqual([4000, 7500]);
  await resetArea(t.db, 'mail');
  await again(t, mails); // newest first: Y is read before Z
  expect(await t.owed()).toBe(11500);
  expect((await debts(t)).map((d) => d[1])).toEqual([4000, 7500]);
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

// The Edit sheet opens for a mail order whose receipt is gone. Its instalments have to follow the amount.
describe('a debt without its receipt, edited', () => {
  async function without(o: Record<string, unknown> = {}) {
    const t = await mailWorld();
    await t.sync([], [order(o)]);
    await resetArea(t.db, 'mail');
    const [{ id }] = await t.db.select().from(liabilityPurchases);
    return { ...t, id };
  }
  test('another amount: the instalments on the same days, in equal parts', async () => {
    const one = await without();
    await updatePurchase(one.db, one.id, { merchant: 'Shop', amountCents: 8500 });
    expect([await one.owed(), await one.instalments()]).toEqual([8500, [['2026-12-01', 8500]]]);
    const three = await without(klarna('pay_in_3'));
    await updatePurchase(three.db, three.id, { merchant: 'Shop', amountCents: 10001 });
    expect(await three.instalments()).toEqual([['2026-11-01', 3334], ['2026-12-01', 3334], ['2026-12-31', 3333]]);
  });
  test('another plan: that plan\'s instalments, from the first due day', async () => {
    const t = await without();
    await updatePurchase(t.db, t.id, { merchant: 'Shop', amountCents: 9000, plan: 'in_3' });
    expect(await t.instalments()).toEqual([['2026-12-01', 3000], ['2026-12-31', 3000], ['2027-01-30', 3000]]);
  });
  test('only the shop\'s name, of an order in instalments the sheet shows as "in 3": its plan and its table stay', async () => {
    const t = await without({ payment_method: 'klarna', bnpl: { plan: 'financing', instalments: [{ due: '2026-12-05', amount_cents: 6000 }, { due: '2027-01-05', amount_cents: 4500 }] } });
    await updatePurchase(t.db, t.id, { merchant: 'Shop.nl', amountCents: 10000, plan: 'in_3' });
    expect(await t.instalments()).toEqual([['2026-12-05', 6000], ['2027-01-05', 4500]]);
    expect((await t.db.select().from(liabilityPurchases))[0]).toMatchObject({ merchant: 'Shop.nl', plan: 'financing', instalments: 2 });
  });
  test('the order read again keeps the amount and the instalments the owner gave it', async () => {
    const t = await without();
    await updatePurchase(t.db, t.id, { merchant: 'Shop', amountCents: 8500 });
    await again(t, [order()]);
    expect([await t.owed(), await t.instalments(), await debts(t)]).toEqual([8500, [['2026-12-01', 8500]], [['Shop', 8500, '2026-12-01']]]);
  });
  describe('and a refund of the order', () => {
    const typedOn = async (t: Awaited<ReturnType<typeof without>>, at: Date, amountCents: number) => {
      jest.setSystemTime(at);
      await updatePurchase(t.db, t.id, { merchant: 'Shop', amountCents });
      jest.setSystemTime(NOW);
    };
    test('one that was in the amount the owner typed is not taken off again', async () => {
      const t = await mailWorld();
      const mails = [order(), refundMail({ cents: 3000 })];
      await t.sync([], mails);
      expect(await t.owed()).toBe(7000);
      await resetArea(t.db, 'mail');
      await updatePurchase(t.db, (await t.db.select().from(liabilityPurchases))[0].id, { merchant: 'Shop', amountCents: 6500 });
      await again(t, mails);
      expect([await t.owed(), await t.instalments()]).toEqual([6500, [['2026-12-01', 6500]]]);
    });
    test('one that came later is', async () => {
      const t = await without();
      await typedOn(t, new Date('2026-11-08T12:00:00Z'), 8500);
      await again(t, [order(), refundMail({ cents: 3000 })]); // 10 Nov
      expect(await t.owed()).toBe(5500);
    });
    test('an order refunded in full is not owed, whatever was typed and when', async () => {
      const t = await without();
      await typedOn(t, NOW, 9000);
      await again(t, [order(), refundMail()]);
      expect([await t.owed(), await debts(t)]).toEqual([0, []]);
    });
  });
});

// Before 24 Dec 2026 a part refund lowered the amount and not the table; the repair leaves a financing table alone (it holds the interest).
test('a financing order that an earlier version lowered was not edited by the owner: its refund counts once', async () => {
  const t = await mailWorld();
  const financed = order({ bnpl: { plan: 'financing', instalments: [{ due: '2026-12-01', amount_cents: 5000 }, { due: '2027-01-01', amount_cents: 5000 }] } });
  await t.sync([], [financed]);
  await t.db.update(liabilityPurchases).set({ amountCents: 7000, remainingCents: 7000 });
  await resetArea(t.db, 'mail');
  await again(t, [financed, refundMail({ cents: 3000 })]);
  expect(await t.owed()).toBe(7000);
});

// A later mail about the order that names no day and no pay-later method, read first because it is newer.
describe('a later mail about the order is read before the confirmation', () => {
  const later = (o: Record<string, unknown> = {}) => orderMail({ id: 'later', at: '2026-11-03T09:00:00Z', purchased_at: null, payment_method: 'unknown', ...o });
  test('on a first connect the confirmation still makes the debt, from the order\'s day', async () => {
    const t = await mailWorld();
    await t.sync([], [order(), later()]);
    expect([await t.owed(), await t.instalments()]).toEqual([10000, [['2026-12-01', 10000]]]);
    expect(await t.seen()).toEqual({ shops: [['Shop', 10000]], variable: 0, budget: 10000, out: 0 });
  });
  test('after "Reset mail" the order takes its debt back, and counts once in Shops', async () => {
    const t = await mailWorld();
    await t.sync([], [order()]);
    await resetArea(t.db, 'mail');
    await again(t, [order(), later()]);
    expect([await t.owed(), (await debts(t)).length, (await t.seen()).shops]).toEqual([10000, 1, [['Shop', 10000]]]);
  });
  test('not when the bank shows that it was paid at once', async () => {
    const t = await mailWorld();
    await t.sync([{ day: '2026-11-03', cents: -10000, named: true }], [later()]);
    await t.sync([], [order(), later()]);
    expect([await t.owed(), (await t.orders())[0].tx, (await t.seen()).shops]).toEqual([0, 1, [['Shop', 10000]]]);
  });
});
