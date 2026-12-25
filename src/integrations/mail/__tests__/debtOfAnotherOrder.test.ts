import { eq } from 'drizzle-orm';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { liabilityPayments, liabilityPurchases } from '@/data/schema';
import { resetArea } from '@/services/reset';
import { freezeClock, klarna, mailWorld, NOW, orderMail, type MailWorld, type TestMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// After a reset a debt stands without its order. Only its own order may take it back; here its mail is never read again.
const debts = async (t: MailWorld) => (await t.db.select().from(liabilityPurchases)).map((p) => [p.amountCents, p.firstDue]).sort();
/** The order is read, its debt made at `made`, then "Reset mail" and a new connection. */
async function left(o: Record<string, unknown>, made: string): Promise<MailWorld> {
  const t = await mailWorld();
  await t.sync([], [orderMail(o)]);
  await t.db.update(liabilityPurchases).set({ createdAt: made });
  await resetArea(t.db, 'mail');
  await t.connectMail();
  return t;
}
const reads = (t: MailWorld, ...mails: TestMail[]) => t.sync([], mails);
const printed = (due: string, cents: number) => ({ payment_method: 'klarna', total_cents: cents, bnpl: { plan: 'pay_later_30', instalments: [{ due, amount_cents: cents }] } });

test('pay later on 1 Oct and in three parts on 31 Oct share a first due day: two debts', async () => {
  const t = await left({ ...klarna(), id: 'b', order_id: 'B-1002', day: '2026-10-01', total_cents: 8000 }, '2026-10-02T08:00:00.000Z');
  await reads(t, orderMail({ ...klarna('pay_in_3'), day: '2026-10-31', total_cents: 12000 }));
  expect(await debts(t)).toEqual([[12000, '2026-10-31'], [8000, '2026-10-31']]);
  expect(await t.owed()).toBe(20000);
});

test('one printed due date on orders of different days: two debts', async () => {
  const t = await left({ ...printed('2026-12-01', 10000), id: 'b', order_id: 'B-1002', day: '2026-10-01' }, '2026-10-02T08:00:00.000Z');
  await reads(t, orderMail({ ...printed('2026-12-01', 10000), day: '2026-10-20' }));
  expect(await t.owed()).toBe(20000);
});

test('financing without instalments: the same amount months later is a new debt, and the old payments do not cover it', async () => {
  const financing = { payment_method: 'klarna', total_cents: 60000, bnpl: { plan: 'financing', instalments: [] } };
  const t = await left({ ...financing, id: 'b', order_id: 'B-1002', day: '2026-04-01' }, '2026-04-02T08:00:00.000Z');
  const [old] = await t.db.select().from(liabilityPurchases);
  const [paid] = await t.bankRows([{ day: '2026-05-01', cents: -60000, name: 'Klarna', named: true }]);
  await t.db.insert(liabilityPayments).values({ liabilityId: old.liabilityId, transactionId: paid, amountCents: 60000, date: '2026-05-01' });
  await afterLiabilityChange(t.db, old.liabilityId, NOW);
  expect(await t.owed()).toBe(0);
  await reads(t, orderMail({ ...financing, day: '2026-11-01' }));
  expect(await t.owed()).toBe(60000);
});

test('a higher debt of the same day is another order\'s: a refund only lowers one', async () => {
  const t = await left({ ...klarna(), id: 'b', order_id: 'B-1002', total_cents: 12000 }, '2026-11-02T08:00:00.000Z');
  await reads(t, orderMail({ ...klarna(), total_cents: 8000 }));
  expect(await debts(t)).toEqual([[12000, '2026-12-01'], [8000, '2026-12-01']]);
});

test('an order\'s own debt is taken back, also when it was made just after midnight in Amsterdam', async () => {
  const t = await left(klarna(), '2026-10-31T23:30:00.000Z'); // 00:30 on 1 Nov, the order's day
  await reads(t, orderMail(klarna()));
  expect(await debts(t)).toEqual([[10000, '2026-12-01']]);
  expect((await t.db.select().from(liabilityPurchases).where(eq(liabilityPurchases.createdAt, '2026-10-31T23:30:00.000Z')))).toHaveLength(1);
});

describe('a mail that names no order day', () => {
  // A reminder of 10 Nov, read first after the reset: dated by its arrival, the order would be later than its own debt of 1 Nov.
  const reminder = (o: Record<string, unknown> = {}) => orderMail({ ...printed('2026-12-01', 10000), id: 'reminder', day: '2026-11-10', purchased_at: null, ...o });
  test('takes the debt with the same printed due day and amount', async () => {
    const t = await left(printed('2026-12-01', 10000), '2026-11-01T10:00:00.000Z');
    await reads(t, reminder());
    expect([await debts(t), await t.owed()]).toEqual([[[10000, '2026-12-01']], 10000]);
  });
  test('not one of another amount', async () => {
    const t = await left(printed('2026-12-01', 8000), '2026-11-01T10:00:00.000Z');
    await reads(t, reminder());
    expect(await t.owed()).toBe(18000);
  });
});
