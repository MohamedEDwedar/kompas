import { matchReceipt, oneReceiptPerDebit, type Claim } from '@/match/receipt';
import { freezeClock, mailWorld, orderMail, refundMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// A cancelled order that was never charged, and the order that replaced it: same shop, same amount, one debit.
test.each([
  ['read in one sync', true],
  ['the first order known from an earlier sync', false],
])('ordered again on the same day, %s: the later order has the debit, and the refund of the first strikes nothing', async (_name, together) => {
  const t = await mailWorld();
  const a = orderMail({ id: 'a', order_id: 'A-1001', at: '2026-11-01T09:00:00Z' });
  const b = orderMail({ id: 'b', order_id: 'B-1002', at: '2026-11-01T10:00:00Z' });
  const refund = refundMail({ number: 'A-1001', day: '2026-11-03' });
  if (!together) await t.sync([], [a]);
  await t.sync([{ day: '2026-11-01', cents: -10000, named: true }], [a, b, refund]);
  const orders = Object.fromEntries((await t.orders()).map((r) => [r.number, r]));
  expect(orders['B-1002']).toMatchObject({ tx: 1, refunded: null });
  expect(orders['A-1001']).toMatchObject({ tx: null, refunded: '2026-11-03' });
  expect((await t.rows())[0].refundedAt).toBeNull();
  expect((await t.seen()).shops).toEqual([['Shop', 10000]]);
});

test('an order that names the debit goes before a later order that only has its amount', async () => {
  const t = await mailWorld();
  await t.sync([{ day: '2026-11-02', cents: -10000, named: true }], [
    orderMail({ id: 'a', order_id: 'A-1001', day: '2026-11-01' }), orderMail({ id: 'x', order_id: 'X-1003', merchant: 'Elders', day: '2026-11-03' }),
  ]);
  expect((await t.orders()).map((r) => [r.number, r.tx]).sort()).toEqual([['A-1001', 1], ['X-1003', null]]);
});

test('the order nearest to the debit has it, not the latest', async () => {
  const t = await mailWorld();
  await t.sync([{ day: '2026-11-01', cents: -10000, named: true }], [orderMail({ id: 'a', order_id: 'A-1001', day: '2026-11-01' }), orderMail({ id: 'b', order_id: 'B-1002', day: '2026-11-03' })]);
  expect((await t.orders()).map((r) => [r.number, r.tx]).sort()).toEqual([['A-1001', 1], ['B-1002', null]]);
});

test('two debits for two equal orders: each order has one', async () => {
  const t = await mailWorld();
  await t.sync([{ day: '2026-11-01', cents: -10000, named: true }, { day: '2026-11-03', cents: -10000, named: true }], [orderMail({ id: 'a', order_id: 'A-1001', day: '2026-11-01' }), orderMail({ id: 'b', order_id: 'B-1002', day: '2026-11-03' })]);
  expect((await t.orders()).map((r) => [r.number, r.tx]).sort()).toEqual([['A-1001', 1], ['B-1002', 2]]);
});

test('two orders that only have the amount of one debit: neither takes it', async () => {
  const t = await mailWorld();
  await t.sync([{ day: '2026-11-02', cents: -10000, name: 'Derde', named: true }], [orderMail({ id: 'a', order_id: 'A-1001' }), orderMail({ id: 'x', order_id: 'X-1003', merchant: 'Elders' })]);
  expect((await t.orders()).map((r) => r.tx)).toEqual([null, null]);
  const alone = await mailWorld(); // one order alone still takes it, as before
  await alone.sync([{ day: '2026-11-02', cents: -10000, name: 'Derde', named: true }], [orderMail()]);
  expect((await alone.orders())[0].tx).toBe(1);
});

describe('oneReceiptPerDebit', () => {
  const claim = (o: Partial<Claim>): Claim => ({ receiptId: 1, transactionId: 9, named: true, gap: 0, placedAt: '2026-11-01', ...o });
  const winner = (...cs: Claim[]) => oneReceiptPerDebit(cs).map((c) => c.receiptId);
  test('a name, then the nearest day, then the later order, then the later row', () => {
    expect(winner(claim({ receiptId: 1, named: false }), claim({ receiptId: 2, gap: 3 }))).toEqual([2]);
    expect(winner(claim({ receiptId: 1, gap: 1 }), claim({ receiptId: 2, gap: 2, placedAt: '2026-11-03' }))).toEqual([1]);
    expect(winner(claim({ receiptId: 1, placedAt: '2026-11-01T10:00:00Z' }), claim({ receiptId: 2, placedAt: '2026-11-01T09:00:00Z' }))).toEqual([1]);
    expect(winner(claim({ receiptId: 1 }), claim({ receiptId: 2 }))).toEqual([2]);
  });
  test('amounts alone: one claim wins, two win nothing; every debit has its own winner', () => {
    expect(winner(claim({ named: false }))).toEqual([1]);
    expect(winner(claim({ receiptId: 1, named: false }), claim({ receiptId: 2, named: false }))).toEqual([]);
    expect(winner(claim({ receiptId: 1 }), claim({ receiptId: 2, transactionId: 8 }))).toEqual([1, 2]);
  });
  test('matchReceipt itself is unchanged for one receipt', () => {
    const row = { id: 9, bookingDate: '2026-11-02', amountCents: -10000, merchantKey: 'name:SHOP', displayName: 'Shop', receiptId: null };
    expect(matchReceipt({ merchant: 'Shop', purchasedAt: '2026-11-01', totalCents: 10000 }, [row], new Date('2026-11-20T10:00:00Z'))).toEqual({ transactionId: 9, confidence: 1, alternatives: [] });
  });
});
