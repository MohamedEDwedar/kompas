import { liabilityPurchases } from '@/data/schema';
import { freezeClock, klarna, mailWorld, orderMail, refundMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// A part refund of an order paid later: no bank credit evens it out, so the order's own spend row and its instalments shrink with it.
const order = () => orderMail(klarna('pay_in_3'));
const thirty = () => refundMail({ cents: 3000 });
const seventy = () => refundMail({ id: 'rest', day: '2026-11-15', cents: 7000 });

test('€ 30 of € 100 in three parts: € 70 in Shops and the budget, the last instalment lower', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  expect(await t.instalments()).toEqual([['2026-11-01', 3334], ['2026-12-01', 3333], ['2026-12-31', 3333]]);
  await t.sync([], [order(), thirty()]);
  expect(await t.owed()).toBe(7000);
  expect(await t.instalments()).toEqual([['2026-11-01', 3334], ['2026-12-01', 3333], ['2026-12-31', 333]]);
  expect(await t.seen()).toEqual({ shops: [['Shop', 7000]], variable: 0, budget: 7000, out: 0 });
  expect((await t.orders())[0]).toMatchObject({ total: 7000, refunded: null });
});

test('the rest refunded later: nothing is owed and nothing counts', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  await t.sync([], [order(), thirty()]);
  await t.sync([], [order(), thirty(), seventy()]);
  expect(await t.owed()).toBe(0);
  expect(await t.instalments()).toEqual([]);
  expect(await t.seen()).toEqual({ shops: [], variable: 0, budget: 0, out: 0 });
  expect((await t.orders())[0].refunded).toBe('2026-11-15');
  expect(await t.rows()).toEqual([]);
});

test('a refund larger than the last instalments takes them away, the last first', async () => {
  const t = await mailWorld();
  await t.sync([], [order(), refundMail({ cents: 5000 })]);
  expect(await t.instalments()).toEqual([['2026-11-01', 3334], ['2026-12-01', 1666]]);
  expect((await t.db.select().from(liabilityPurchases))[0]).toMatchObject({ amountCents: 5000, firstDue: '2026-11-01', instalments: 2 });
});

test('an order paid at once keeps its bank row: the bank\'s credit evens it out', async () => {
  const t = await mailWorld();
  await t.sync([{ day: '2026-11-01', cents: -10000, named: true }, { day: '2026-11-12', cents: 3000, named: true }], [orderMail(), thirty()]);
  expect((await t.rows())[0].amountCents).toBe(-10000);
  expect((await t.seen()).shops).toEqual([['Shop', 7000]]);
});
