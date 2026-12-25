import { categoryIdByKey } from '@/data/repos/categories';
import { listLiabilities, listLiabilityPurchases, listOpenPurchaseParts } from '@/data/repos/liabilities';
import { upsertRule } from '@/data/repos/rules';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { resetArea } from '@/services/reset';
import { freezeClock, klarna, mailWorld, NOW, orderMail, refundMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock(); // 20 Nov 2026

// Which order a payment paid. A refunded order keeps what was paid on it: that money comes back, it pays nobody else's debt.
async function klarnaWorld() {
  const t = await mailWorld();
  await upsertRule(t.db, { merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId: (await categoryIdByKey(t.db, CATEGORY_KEY.outstanding))!, confidence: 1, source: 'seed' });
  /** What is still owed per shop. */
  const open = async () => Object.fromEntries((await listOpenPurchaseParts(t.db)).map((p) => [p.name, p.cents]));
  return { ...t, open };
}
const paid = (day: string, cents: number) => ({ day, cents: -cents, name: 'Klarna' });
/** € 100 at Shop on 1 Oct, due 31 Oct, and € 50 at Elders on 1 Nov, due 1 Dec. */
const first = (o: Record<string, unknown> = {}) => orderMail({ ...klarna(), id: 'a', order_id: 'A-1001', day: '2026-10-01', ...o });
const second = (o: Record<string, unknown> = {}) => orderMail({ ...klarna(), id: 'b', order_id: 'B-1002', merchant: 'Elders', total_cents: 5000, ...o });
const refund = (o: Record<string, unknown> = {}) => refundMail({ number: 'A-1001', ...o });

describe('paid and then refunded, with another order open', () => {
  const payment = paid('2026-10-31', 10000);
  test.each([
    ['the payment known before the refund', [[[payment], false], [[], true]]],
    ['the payment in the sync of the refund', [[[], false], [[payment], true]]],
    ['all of it in the first sync', [[[payment], true]]],
  ] as [string, [ReturnType<typeof paid>[], boolean][]][])('%s: the other order is still owed', async (_name, syncs) => {
    const t = await klarnaWorld();
    for (const [rows, refunded] of syncs) await t.sync(rows, refunded ? [first(), second(), refund()] : [first(), second()]);
    expect(await t.owed()).toBe(5000);
    expect(await t.open()).toEqual({ Elders: 5000 });
    expect(await t.instalments()).toEqual([['2026-12-01', 5000]]);
  });

  test('two of three parts paid, then half of the price refunded: what was paid too much pays nobody else', async () => {
    const t = await klarnaWorld();
    await t.sync([paid('2026-09-20', 3334), paid('2026-10-20', 3333)], [first({ ...klarna('pay_in_3'), day: '2026-09-20' }), second(), refund({ cents: 5000 })]);
    expect(await t.owed()).toBe(5000);
    expect(await t.open()).toEqual({ Elders: 5000 });
  });

  test('refunded before it was paid: a later payment of the same amount is the other order\'s', async () => {
    const t = await klarnaWorld();
    await t.sync([paid('2026-11-04', 10000)], [first(), second({ day: '2026-10-05', total_cents: 10000 }), refund({ day: '2026-10-10' })]);
    expect(await t.owed()).toBe(0);
  });

  test('refunded in full before "Reset mail": the same after it', async () => {
    const t = await klarnaWorld();
    const mails = [first(), second(), refund()];
    await t.sync([payment], mails);
    await resetArea(t.db, 'mail');
    await t.connectMail();
    await t.sync([], mails);
    expect(await t.owed()).toBe(5000);
  });
});

test('the only order, paid and refunded: nothing is owed, and that is known', async () => {
  const t = await klarnaWorld();
  await t.sync([paid('2026-10-31', 10000)], [first(), refund()]);
  expect((await listLiabilities(t.db, NOW))[0]).toMatchObject({ currentBalanceCents: 0, balanceSource: 'derived' });
  expect(await t.open()).toEqual({});
  expect(await listLiabilityPurchases(t.db, false, NOW)).toEqual([]);
});

describe('payments and the day an order was placed', () => {
  test('payments for orders Kompas never saw do not pay a later order', async () => {
    const t = await klarnaWorld();
    await t.sync([paid('2026-07-15', 6000), paid('2026-08-14', 6000)], [orderMail(klarna())]);
    expect(await t.owed()).toBe(10000);
  });
  test('the first part paid on the order\'s day counts, also when its mail names a day a little later', async () => {
    const t = await klarnaWorld();
    await t.sync([paid('2026-11-01', 3334)], [orderMail({ ...klarna('pay_in_3'), day: '2026-11-03' })]);
    expect(await t.owed()).toBe(6666);
  });
  test('orders read in one run are paid off oldest first', async () => {
    const t = await klarnaWorld();
    await t.sync([paid('2026-10-31', 4000)], [first({ total_cents: 8000 }), second()]);
    expect(await t.owed()).toBe(9000);
    expect(await t.open()).toEqual({ Shop: 4000, Elders: 5000 });
  });
});
