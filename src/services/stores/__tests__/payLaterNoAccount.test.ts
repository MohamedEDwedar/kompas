import { resetArea } from '@/services/reset';
import { storePurchases } from '../purchases';
import { freezeClock, klarna, mailWorld, orderMail, refundMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// A pay-later order without a spend row (no account yet, or a reset took the rows) is one purchase: its receipt's, on the order day.
const order = () => orderMail({ ...klarna(), day: '2026-10-28' });
const OCTOBER = ['2026-10-01', '2026-10-31'] as const;

test('read before any account exists: once, on the day it was ordered', async () => {
  const t = await mailWorld({ bank: false });
  await t.sync([], [order()]);
  expect((await t.seen(...OCTOBER)).shops).toEqual([['Shop', 10000]]);
  expect((await t.seen()).shops).toEqual([]);
  expect((await storePurchases(t.db, 'name:SHOP', { from: '2026-01-01', to: '2026-12-31' })).map((p) => [p.date, p.cents, p.sources, p.status, p.open.kind]))
    .toEqual([['2026-10-28', 10000, ['mail', 'bnpl'], 'charged', 'receipt']]);
  expect(await t.owed()).toBe(10000);
});

test('refunded in part before any account exists: what is left', async () => {
  const t = await mailWorld({ bank: false });
  await t.sync([], [order(), refundMail({ cents: 3000 })]);
  expect((await t.seen(...OCTOBER)).shops).toEqual([['Shop', 7000]]);
});

test('the bank connected later: the spend is booked once, on the order day, and counts in its budget', async () => {
  const t = await mailWorld({ bank: false });
  await t.sync([], [order()]);
  await t.connectBank();
  await t.sync([], []);
  await t.sync([], []);
  expect((await t.rows()).map((r) => [r.bookingDate, r.amountCents, r.source])).toEqual([['2026-10-28', -10000, 'manual']]);
  expect(await t.seen(...OCTOBER)).toEqual({ shops: [['Shop', 10000]], variable: 0, budget: 10000, out: 0 });
});

test('after Reset transactions the same: once, and booked again at the next sync', async () => {
  const t = await mailWorld();
  await t.sync([], [order()]);
  await resetArea(t.db, 'transactions');
  expect((await t.seen(...OCTOBER)).shops).toEqual([['Shop', 10000]]);
  expect((await t.seen()).shops).toEqual([]);
  await t.sync([], []);
  expect((await t.seen(...OCTOBER)).budget).toBe(10000);
});

test('a refunded order, and one that is no longer paid later, are not booked', async () => {
  const { undoPayLater } = require('@/integrations/liabilities/bnplCommon') as typeof import('@/integrations/liabilities/bnplCommon');
  const { NOW } = require('@/test-utils/mailFixture') as typeof import('@/test-utils/mailFixture');
  const t = await mailWorld({ bank: false });
  await t.sync([], [order(), refundMail(), orderMail({ ...klarna(), id: 'two', order_id: 'B-1002', day: '2026-11-02' })]);
  await undoPayLater(t.db, (await t.orders()).find((r) => r.number === 'B-1002')!.id, NOW);
  await t.connectBank();
  await t.sync([], []);
  expect(await t.rows()).toEqual([]);
});
