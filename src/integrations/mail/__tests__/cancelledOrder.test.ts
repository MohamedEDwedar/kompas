import { dismissedLiabilityKey } from '@/data/repos/liabilities';
import { setSetting } from '@/data/repos/settings';
import { alerts, liabilityPurchases, mailMessages } from '@/data/schema';
import { resetArea } from '@/services/reset';
import { freezeClock, klarna, mailbox, mailWorld, NOW, orderMail, refundMail, type MailWorld, type TestMail } from '@/test-utils/mailFixture';
import { isCancelledOrder } from '../classify';
import { runMailStep } from '../sync';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// An order that is cancelled before it was charged: no debit comes and no refund. The mail's subject says so; the model only reads which
// order it is. In doubt nothing happens: an order too many in Shops can be seen, one that is gone cannot.
const order = (o: Record<string, unknown> = {}) => orderMail(o); // € 100 at Shop on 1 Nov, number 70012345
const cancel = (o: Record<string, unknown> = {}, subject = 'Je bestelling is geannuleerd'): TestMail => ({ ...orderMail({ id: 'cancel', at: '2026-11-02T09:00:00Z', ...o }), subject });
const GONE = { shops: [], variable: 0, budget: 0, out: 0 };
const line = (name: string) => ({ name, qty: 1, line_total_cents: 5000 });
const struck = async (t: MailWorld) => Object.fromEntries((await t.orders()).map((r) => [r.number, r.refunded]));
const noted = async (t: MailWorld) => (await t.db.select().from(alerts)).map((a) => a.kind);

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

test('the model calls it a refund of nothing: a cancellation all the same, and no refund in the Inbox', async () => {
  const t = await mailWorld();
  await t.sync([], [order(), cancel({ kind: 'refund', order_id: null, refund_of_order_id: '70012345', total_cents: 0 })]);
  expect([await t.seen(), await noted(t)]).toEqual([GONE, []]);
});

// A subject line never takes a debt away: nothing brings it back.
describe('paid later: left as it is', () => {
  test('the debt, its instalment and the spend stay', async () => {
    const t = await mailWorld();
    await t.sync([], [order(klarna()), cancel()]);
    expect([await t.owed(), await t.instalments(), (await t.seen()).shops, await struck(t)]).toEqual([10000, [['2026-12-01', 10000]], [['Shop', 10000]], { 70012345: null }]);
  });
  test('an order without a debt, because the owner deleted the provider', async () => {
    const t = await mailWorld();
    await setSetting(t.db, dismissedLiabilityKey('klarna'), true);
    await t.sync([], [order(klarna()), cancel()]);
    expect(await struck(t)).toEqual({ 70012345: null });
  });
  test('a run that was cut off before the mail that says so', async () => {
    const t = await mailWorld();
    const mails = [order(klarna()), order({ id: 'later', at: '2026-11-01T12:00:00Z', purchased_at: null, payment_method: 'unknown' }), cancel()];
    const box = mailbox(mails);
    const cutOff = (async (url: string, init: { body: string }) => {
      if ((JSON.parse(init.body).messages[1].content as string).split('\n')[5] === 'order') throw new TypeError('offline');
      return box.fetchImpl(url, init as RequestInit);
    }) as unknown as typeof fetch;
    await runMailStep(t.db, NOW, { ...box, fetchImpl: cutOff, force: true });
    await t.sync([], mails);
    expect([await t.owed(), await struck(t)]).toEqual([10000, { 70012345: null }]);
  });
  test('the cancellation itself names a pay-later method, the order\'s own mail none', async () => {
    const t = await mailWorld();
    await t.sync([], [order({ payment_method: 'unknown' }), cancel(klarna())]);
    expect([await struck(t), (await t.seen()).shops]).toEqual([{ 70012345: null }, [['Shop', 10000]]]);
  });

  // The shop's mail names no method. The owner lets Kompas read the provider's mail later, and that one does.
  describe('the method is learned after the cancellation', () => {
    const shop = order({ payment_method: 'unknown' }), off = cancel({ payment_method: 'unknown' });
    const provider = (o: Record<string, unknown> = {}) => order({ ...klarna(), id: 'provider', at: '2026-11-01T10:00:00Z', ...o });
    const state = async (t: MailWorld) => [await t.owed(), (await t.db.select().from(liabilityPurchases)).length, await t.instalments(), (await t.seen()).shops, await struck(t)];
    const OWED = [10000, 1, [['2026-12-01', 10000]], [['Shop', 10000]], { 70012345: null }];
    test.each([
      ['all read at once', [[shop, off, provider()]]],
      ['a mail from before the cancellation', [[shop, off], [shop, off, provider()]]],
      ['a mail from after it', [[shop, off], [shop, off, provider({ at: '2026-11-02T10:00:00Z' })]]],
    ] as [string, TestMail[][]][])('%s: the order is back, with its debt; the same after "Reset mail"', async (_name, syncs) => {
      const t = await mailWorld();
      for (const mails of syncs) await t.sync([], mails);
      expect(await state(t)).toEqual(OWED);
      await resetArea(t.db, 'mail');
      await t.connectMail();
      await t.sync([], syncs[syncs.length - 1]);
      expect(await state(t)).toEqual(OWED);
    });
    test('paid at once: it stays struck, also after "Reset mail"', async () => {
      const t = await mailWorld();
      const mails = [shop, off, provider({ payment_method: 'ideal', bnpl: null })];
      await t.sync([], [shop, off]);
      await t.sync([], mails);
      expect([await t.owed(), await t.seen(), await struck(t)]).toEqual([0, GONE, { 70012345: '2026-11-02' }]);
      await resetArea(t.db, 'mail');
      await t.connectMail();
      await t.sync([], mails);
      expect([await t.owed(), await t.seen(), await struck(t)]).toEqual([0, GONE, { 70012345: '2026-11-02' }]);
    });
    test('the shop said that it was paid at once: another mail does not make a debt of it', async () => {
      const t = await mailWorld();
      await t.sync([], [order(), off]);
      await t.sync([], [order(), off, provider()]);
      expect([await t.owed(), await t.seen(), await struck(t)]).toEqual([0, GONE, { 70012345: '2026-11-02' }]);
    });
  });
});

describe('charged after all', () => {
  test('the debit brings the order back, and a refund then strikes the row', async () => {
    const t = await mailWorld();
    const mails = [order(), cancel()];
    await t.sync([], mails);
    await t.sync([{ day: '2026-11-03', cents: -10000 }], mails);
    const [row] = await t.rows();
    expect([(await t.orders()).map((r) => [r.refunded, r.tx]), (await t.seen()).shops]).toEqual([[[null, row.id]], [['Shop', 10000]]]);
    await t.sync([], [...mails, refundMail()]);
    expect([(await t.rows())[0].refundedAt, await noted(t)]).toEqual(['2026-11-10', ['refund_received']]);
  });
  test('a debit days later counts by itself, once', async () => {
    const t = await mailWorld();
    await t.sync([], [order(), cancel()]);
    await t.sync([{ day: '2026-11-05', cents: -10000 }], []);
    expect((await t.seen()).shops).toEqual([['Shop', 10000]]);
  });
  test('the same ordered again: the debit is the new order\'s', async () => {
    const t = await mailWorld();
    await t.sync([], [order({ order_id: 'A-1001' }), cancel({ order_id: 'A-1001' }), order({ id: 'b', order_id: 'B-1002', at: '2026-11-02T10:00:00Z' })]);
    await t.sync([{ day: '2026-11-02', cents: -10000 }], []);
    expect([await struck(t), (await t.seen()).shops]).toEqual([{ 'A-1001': '2026-11-02', 'B-1002': null }, [['Shop', 10000]]]);
  });
  test('a stranger\'s debit of the same amount does not', async () => {
    const t = await mailWorld();
    await t.sync([], [order(), cancel()]);
    await t.sync([{ day: '2026-11-03', cents: -10000, name: 'Elders', named: true }], []);
    expect(await struck(t)).toEqual({ 70012345: '2026-11-02' });
  });
});

// "Payment not finished in time", and five minutes later it is ordered or paid all the same.
describe('a mail about the order that is newer than its cancellation', () => {
  const first = order({ at: '2026-11-01T08:00:00Z' }), off = cancel({ at: '2026-11-01T08:30:00Z' }), again = order({ id: 'again', at: '2026-11-01T09:00:00Z' });
  test.each([
    ['all in one sync', [[first, off, again]]],
    ['the first mail is no longer there', [[off, again]]],
    ['the first mail known before', [[first], [first, off, again]]],
    ['a sync before the newer mail', [[first, off], [first, off, again]]],
  ] as [string, TestMail[][]][])('%s: the order counts', async (_name, syncs) => {
    const t = await mailWorld();
    for (const mails of syncs) await t.sync([], mails);
    expect([await struck(t), (await t.seen()).shops]).toEqual([{ 70012345: null }, [['Shop', 10000]]]);
  });
  test('cancelled once more after it: gone again', async () => {
    const t = await mailWorld();
    await t.sync([], [first, off]);
    await t.sync([], [first, off, again, { ...off, id: 'off2', at: '2026-11-03T09:00:00Z' }]);
    expect([await struck(t), await t.seen()]).toEqual([{ 70012345: '2026-11-03' }, GONE]);
  });
});

// Cancelled and ordered again (another size): the refund mail is about the cancelled one.
describe('the refund of a cancelled order, with the same ordered again', () => {
  const a = order({ order_id: 'A-1001' }), off = cancel({ order_id: 'A-1001' });
  const b = (o: Record<string, unknown> = {}) => order({ id: 'b', order_id: 'B-1002', at: '2026-11-02T10:00:00Z', ...o });
  test('without a number: the new order stays; a second refund is the new one\'s', async () => {
    const t = await mailWorld();
    const mails = [a, off, b(), refundMail({ number: null, day: '2026-11-04' })];
    await t.sync([], mails);
    expect([(await t.seen()).shops, await noted(t)]).toEqual([[['Shop', 10000]], ['refund_received']]);
    await t.sync([], [...mails, refundMail({ id: 'refund2', number: null, day: '2026-11-12' })]);
    expect((await t.seen()).shops).toEqual([]);
  });
  test('with its number: said once in the Inbox', async () => {
    const t = await mailWorld();
    await t.sync([], [a, off, b(), refundMail({ number: 'A-1001' })]);
    expect([(await t.seen()).shops, await noted(t)]).toEqual([[['Shop', 10000]], ['refund_received']]);
  });
  test('without a number, but paid as the new one was: the new one\'s', async () => {
    const t = await mailWorld();
    await t.sync([], [a, off, b(klarna()), refundMail({ number: null, day: '2026-11-04', payment_method: 'klarna' })]);
    expect([await t.owed(), await t.seen()]).toEqual([0, GONE]);
  });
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
    'Order confirmed, free cancellation until tomorrow', 'Je bestelling: gratis annulering tot morgen', 'Je retour voor je bestelling is geannuleerd',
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
  test('no number: with two such orders, with one paid later, and with two of which one was charged', async () => {
    await kept([order({ order_id: 'A-1001' }), order({ id: 'b', order_id: 'B-1002' }), cancel({ order_id: null })]);
    expect(await (await kept([order({ ...klarna(), order_id: null }), cancel({ order_id: null })])).owed()).toBe(10000);
    await kept([order({ order_id: 'A-1001' }), order({ id: 'b', order_id: 'B-1002', day: '2026-11-05' }), cancel({ order_id: null, at: '2026-11-06T09:00:00Z' })], [{ day: '2026-11-01', cents: -10000, named: true }]);
  });
  test('no number, about an order that is off already: not the same ordered again', async () => {
    const t = await mailWorld();
    await t.sync([], [order({ order_id: 'A-1001' }), cancel({ order_id: 'A-1001' }), order({ id: 'b', order_id: 'B-1002', at: '2026-11-02T10:00:00Z' }), { ...cancel({ order_id: null }), id: 'cancel2', at: '2026-11-02T11:00:00Z' }]);
    expect(await struck(t)).toEqual({ 'A-1001': '2026-11-02', 'B-1002': null });
  });
  test('the number of another shop\'s order, or of no order', async () => {
    await kept([order(), cancel({ merchant: 'Elders' })]);
    await kept([order(), cancel({ order_id: '80099999' })]);
  });
});

// Subjects the rules leave to the model otherwise: this rule alone says "cancelled", never the model.
test.each([
  'Part of your order has been cancelled', 'Your order has been partially cancelled', '2 items of your order were cancelled', 'Your order could not be cancelled', 'Has your order been cancelled?', 'Your subscription has been cancelled',
  // The return, the delivery or the payment is off, not the order.
  'Je retour voor bestelling 70012345 is geannuleerd', 'Your return for order 70012345 has been cancelled',
  'De bezorging van je bestelling is geannuleerd', 'Je bezorgafspraak voor bestelling 70012345 is geannuleerd', 'De levering van je bestelling is geannuleerd', 'Delivery of your order was cancelled',
  'Je betaling voor bestelling 70012345 is geannuleerd', 'Payment for your order was cancelled',
  // A warning.
  'Je bestelling zal worden geannuleerd', 'Je bestelling dreigt geannuleerd te worden', 'Your order may be cancelled', 'Avoid your order being cancelled', 'Voorkom dat je bestelling geannuleerd is',
  // A part of it, or the terms.
  'Een pakket uit je bestelling is geannuleerd', 'Nike Air Max uit je bestelling is geannuleerd', 'Nike Air Max from your order has been cancelled', 'Bestelling bevestigd, annulering mogelijk tot 5 november',
])('no whole order is off: "%s"', (subject) => {
  expect(isCancelledOrder(subject)).toBe(false);
});
test.each(['Je bestelling is geannuleerd', 'Bestelling 70012345 geannuleerd', 'Annulering van je bestelling 70012345', 'Je bestelling bij Shop.nl is geannuleerd', 'Your order 70012345 has been cancelled', 'Order canceled'])('the whole order is off: "%s"', (subject) => {
  expect(isCancelledOrder(subject)).toBe(true);
});
