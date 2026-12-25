import { mailMessages } from '@/data/schema';
import { freezeClock, klarna, mailWorld, orderMail, type TestMail } from '@/test-utils/mailFixture';
import { isCancelledOrder } from '../classify';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// An order that is cancelled before it was charged: no debit comes and no refund. The mail's subject says so; the model only reads which
// order it is. In doubt nothing happens: an order too many in Shops can be seen, one that is gone cannot.
const order = (o: Record<string, unknown> = {}) => orderMail(o); // € 100 at Shop on 1 Nov, number 70012345
const cancel = (o: Record<string, unknown> = {}, subject = 'Je bestelling is geannuleerd'): TestMail => ({ ...orderMail({ id: 'cancel', at: '2026-11-02T09:00:00Z', ...o }), subject });
const GONE = { shops: [], variable: 0, budget: 0, out: 0 };
const line = (name: string) => ({ name, qty: 1, line_total_cents: 5000 });

test.each([
  ['the order known before', [[order()], [order(), cancel()]]],
  ['both in the first sync, the cancellation read first', [[order(), cancel()]]],
  ['an English subject', [[order()], [order(), cancel({}, 'Your order 70012345 has been cancelled')]]],
  ['no total stated', [[order()], [order(), cancel({ total_cents: 0 }, 'Annulering van je bestelling 70012345')]]],
  ['no order day stated', [[order(), cancel({ purchased_at: null })]]],
  ['no number, and only one such order waits', [[order({ order_id: null }), cancel({ order_id: null })]]],
] as [string, TestMail[][]][])('%s: the order counts nothing any more', async (_name, syncs) => {
  const t = await mailWorld();
  for (const mails of syncs) await t.sync([], mails);
  expect(await t.seen()).toEqual(GONE);
  expect((await t.orders()).map((r) => [r.refunded, r.tx])).toEqual([['2026-11-02', null]]);
  expect((await t.db.select().from(mailMessages)).find((m) => m.messageId === 'cancel')).toMatchObject({ classification: 'cancelled', processedAt: expect.any(String) });
});

test('paid later: nothing is owed, no instalment, no spend', async () => {
  const t = await mailWorld();
  await t.sync([], [order(klarna())]);
  expect(await t.owed()).toBe(10000);
  await t.sync([], [order(klarna()), cancel()]);
  expect([await t.owed(), await t.instalments(), await t.seen(), await t.rows()]).toEqual([0, [], GONE, []]);
});

test('paid after all: the debit counts, once', async () => {
  const t = await mailWorld();
  await t.sync([], [order(), cancel()]);
  await t.sync([{ day: '2026-11-05', cents: -10000 }], []);
  expect((await t.seen()).shops).toEqual([['Shop', 10000]]);
});

describe('left as it is', () => {
  const kept = async (mails: TestMail[], rows: Parameters<Awaited<ReturnType<typeof mailWorld>>['sync']>[0] = []) => {
    const t = await mailWorld();
    await t.sync(rows, mails);
    expect((await t.orders()).map((r) => r.refunded)).toEqual(mails.filter((m) => m.id !== 'cancel').map(() => null));
    return t;
  };
  test.each([
    'Een artikel uit je bestelling is geannuleerd', 'Je bestelling is gedeeltelijk geannuleerd', 'Order confirmed, but part of it has been cancelled',
    'Je verzoek tot annulering van je bestelling is ontvangen', 'Je bestelling kan niet worden geannuleerd', 'Je bestelling wordt geannuleerd als je niet betaalt',
    'Order confirmed, free cancellation until tomorrow', 'Je bestelling: gratis annulering tot morgen',
  ])('"%s"', async (subject) => {
    expect((await (await kept([order(), cancel({}, subject)])).seen()).shops).toEqual([['Shop', 10000]]);
  });
  test('a mail that states less than the order, or lists only some of its lines', async () => {
    await kept([order(), cancel({ total_cents: 5000 })]);
    await kept([order({ items: [line('Boek'), line('Pen')] }), cancel({ total_cents: 0, items: [line('Pen')] })]);
  });
  test('an order the bank shows as paid: its credit evens it out', async () => {
    const t = await kept([order(), cancel()], [{ day: '2026-11-01', cents: -10000, named: true }]);
    expect([(await t.orders())[0].tx, (await t.rows())[0].refundedAt]).toEqual([1, null]);
  });
  test('no number: with two such orders, and with one paid later', async () => {
    await kept([order({ order_id: 'A-1001' }), order({ id: 'b', order_id: 'B-1002' }), cancel({ order_id: null })]);
    expect(await (await kept([order({ ...klarna(), order_id: null }), cancel({ order_id: null })])).owed()).toBe(10000);
  });
  test('the number of another shop\'s order, or of no order', async () => {
    await kept([order(), cancel({ merchant: 'Elders' })]);
    await kept([order(), cancel({ order_id: '80099999' })]);
  });
});

// Subjects the rules leave to the model otherwise: this rule alone says "cancelled", never the model.
test.each(['Part of your order has been cancelled', 'Your order has been partially cancelled', '2 items of your order were cancelled', 'Your order could not be cancelled', 'Has your order been cancelled?', 'Your subscription has been cancelled'])('no whole order is off: "%s"', (subject) => {
  expect(isCancelledOrder(subject)).toBe(false);
});
